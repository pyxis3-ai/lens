import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { dirname } from "path";
import { config } from "./config";
import { memo } from "./cache";
import { store } from "./db";
import { k8sGet, parseMem } from "./kube";
import type { DiskReport, Machine } from "../src/lib/types";

const ENTER_HOST = ["nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"];
export const HOST_ROOT = "/proc/1/root";

type Image = DiskReport["images"][number];
type Volume = DiskReport["volumes"][number];
type Folder = DiskReport["folders"][number];

const bare = (ref: string) => {
  const name = ref.replace(/^docker\.io\/(library\/)?/, "");
  return name.includes("@") || name.split("/").pop()!.includes(":") ? name : `${name}:latest`;
};
const depth = (path: string) => path.split("/").filter(Boolean).length;

export async function host(cmd: string[], timeout = config.hostTimeout): Promise<string> {
  const proc = Bun.spawn([...ENTER_HOST, ...cmd], { stdout: "pipe", stderr: "ignore", timeout });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out;
}

export async function volumePaths(): Promise<Volume[]> {
  return ((await k8sGet("/api/v1/persistentvolumes"))?.items ?? [])
    .map((pv: any) => ({
      namespace: pv.spec.claimRef?.namespace ?? "",
      claim: pv.spec.claimRef?.name ?? pv.metadata.name,
      path: pv.spec.local?.path ?? pv.spec.hostPath?.path ?? "",
      capacity: parseMem(pv.spec.capacity?.storage ?? ""),
      bytes: null,
    }))
    .filter((v: Volume) => v.path);
}

function parseImages(listing: string, usedNames: Set<string>, usedDigests: Set<string>): Image[] {
  const byDigest = new Map<string, Image>();
  for (const line of listing.split("\n").slice(1)) {
    const [ref, , digest, size, unit] = line.trim().split(/\s+/);
    if (!digest?.startsWith("sha256:")) continue;
    const image = byDigest.get(digest) ?? { digest, names: [], refs: [], bytes: parseMem(size + unit.replace(/B$/, "")), used: usedDigests.has(digest) };
    image.refs.push(ref);
    if (!ref.startsWith("sha256:") && !ref.includes("@")) image.names.push(bare(ref));
    byDigest.set(digest, image);
  }
  for (const image of byDigest.values()) image.used ||= image.refs.some((r) => usedDigests.has(r) || usedNames.has(bare(r)) || /(^|\/)pause:/.test(r));
  return [...byDigest.values()].sort((a, b) => Number(a.used) - Number(b.used) || b.bytes - a.bytes);
}

function parseDu(output: string, volumes: string[]): { sizes: Map<string, number>; folders: Folder[] } {
  const sizes = new Map(
    output
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split("\t").reverse() as [string, string])
      .map(([path, bytes]) => [path, Number(bytes)]),
  );
  const listed = new Map<string, number>();
  for (const [path, bytes] of sizes) if (path !== "/") listed.set(dirname(path), (listed.get(dirname(path)) ?? 0) + bytes);
  const folders = [...sizes]
    .filter(([path]) => !volumes.some((v) => path === v || path.startsWith(`${v}/`)))
    .map(([path, bytes]): Folder => (listed.has(path) ? { path, bytes: bytes - listed.get(path)!, own: true } : { path, bytes }))
    .filter((f) => f.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));
  return { sizes, folders };
}

const parseUpdates = (aptSimulation: string) => {
  const upgraded = aptSimulation.match(/^(\d+) upgraded,/m);
  return upgraded ? Number(upgraded[1]) : null;
};

async function images(): Promise<Image[]> {
  const usedNames = new Set<string>();
  const usedDigests = new Set<string>();
  const specs = (spec: any) => [...(spec?.containers ?? []), ...(spec?.initContainers ?? [])].forEach((c: any) => usedNames.add(bare(c.image)));
  const [pods, ...workloads] = await Promise.all(
    ["/api/v1/pods", "/apis/apps/v1/deployments", "/apis/apps/v1/statefulsets", "/apis/apps/v1/daemonsets", "/apis/batch/v1/cronjobs", "/apis/batch/v1/jobs"].map(k8sGet),
  );
  if (!pods || workloads.includes(null)) throw new Error("could not list every workload, so no image can be called unused");
  for (const pod of pods.items) {
    specs(pod.spec);
    for (const status of [...(pod.status.containerStatuses ?? []), ...(pod.status.initContainerStatuses ?? [])]) {
      usedNames.add(bare(status.image));
      const digest = status.imageID?.match(/sha256:[0-9a-f]{64}/)?.[0];
      if (digest) usedDigests.add(digest);
    }
  }
  for (const list of workloads) for (const w of list.items) specs((w.spec.jobTemplate?.spec ?? w.spec).template?.spec);
  return parseImages(await host([...config.hostCtr, "images", "ls"]), usedNames, usedDigests);
}

export const backupJob = () => k8sGet(`/apis/batch/v1/namespaces/${config.backupCronJob.replace("/", "/cronjobs/")}`);

async function backups(sizes: Map<string, number>): Promise<DiskReport["backups"]> {
  if (!config.backupCronJob) return null;
  const [cronJob, listing] = await Promise.all([backupJob(), host(["ls", "-1", config.backupDir])]);
  const snapshots = listing.split("\n").filter(Boolean).sort();
  return {
    cronJob: config.backupCronJob,
    schedule: cronJob?.spec?.schedule ?? null,
    suspended: cronJob?.spec?.suspend ?? false,
    lastRun: cronJob?.status?.lastScheduleTime ?? null,
    lastSuccess: cronJob?.status?.lastSuccessfulTime ?? null,
    snapshots: snapshots.length,
    newest: snapshots.at(-1) ?? null,
    bytes: sizes.get(config.backupDir) ?? null,
  };
}

async function measure(): Promise<Pick<DiskReport, "volumes" | "folders" | "backups">> {
  const volumes = await volumePaths();
  const levels = Math.max(4, depth(config.backupDir), ...volumes.map((v) => depth(v.path)));
  const { sizes, folders } = parseDu(
    await host(
      ["nice", "-n", "19", "ionice", "-c", "3", "sh", "-c", `du -xB1 -d ${levels} /; find / -xdev -maxdepth ${levels} -type f -size +${config.bigFileMB}M -printf '%s\\t%p\\n'`],
      config.diskTimeout,
    ),
    volumes.map((v) => v.path),
  );
  for (const v of volumes) v.bytes = sizes.get(v.path) ?? null;
  return { volumes: volumes.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0)), folders: folders.slice(0, 25), backups: await backups(sizes) };
}

const EMPTY = { scannedAt: 0, volumes: [], folders: [], images: [], backups: null };
let report: Omit<DiskReport, "available" | "scanning"> = store.kept("disk") ?? EMPTY;
let scanning: Promise<void> | null = null;

function scan() {
  scanning ??= Promise.all([measure(), images()])
    .then(([measured, i]) => void store.keep("disk", (report = { scannedAt: Date.now(), ...measured, images: i })))
    .catch((e) => void (report = { ...EMPTY, scannedAt: Date.now(), error: (e as Error).message }))
    .finally(() => (scanning = null));
  return scanning;
}

export const disk = {
  report: (): DiskReport => ({ available: config.hostAccess, scanning: !!scanning, ...report }),
  scan: () => void scan(),
  async prune() {
    const unused = (await images()).filter((i) => !i.used);
    if (unused.length) await host([...config.hostCtr, "images", "rm", "--sync", ...unused.flatMap((i) => i.refs)], config.diskTimeout);
    await scan();
    if (report.error) return { ok: false, error: report.error };
    const left = unused.filter((i) => report.images.some((kept) => kept.digest === i.digest)).length;
    return { ok: !left, removed: unused.length - left, error: left ? `${left} of ${unused.length} unused images are still there` : undefined };
  },
  start() {
    if (!config.hostAccess) return;
    const due = () => Date.now() - report.scannedAt >= config.diskScanInterval && scan();
    due();
    setInterval(due, config.cleanupInterval);
  },
};

export const machine = memo(config.machineCacheTTL, async (): Promise<Machine | null> => {
  if (!config.hostAccess) return null;
  const [simulation, packages] = await Promise.all([host(["apt-get", "-s", "upgrade"]), readFile(`${HOST_ROOT}/var/run/reboot-required.pkgs`, "utf-8").catch(() => "")]);
  return {
    updates: parseUpdates(simulation),
    rebootRequired: existsSync(`${HOST_ROOT}/var/run/reboot-required`),
    rebootPackages: [...new Set(packages.split("\n").filter(Boolean))],
    banJail: config.banJail,
  };
});

export async function nodeShell() {
  const namespace = (await readFile(`${dirname(config.k8sTokenPath)}/namespace`, "utf-8")).trim();
  return { type: "exec", namespace, pod: process.env.HOSTNAME, command: [...ENTER_HOST, "bash", "-l"], label: `node ${config.nodeName}` };
}
