import { readFile } from "fs/promises";
import { dirname } from "path";
import { config } from "./config";
import { k8sGet, parseMem } from "./k8s";
import type { DiskReport } from "../src/lib/types";

type Image = DiskReport["images"][number];
type Volume = DiskReport["volumes"][number];

export const ENTER_HOST = ["nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"];

const bare = (ref: string) => {
  const name = ref.replace(/^docker\.io\/(library\/)?/, "");
  return name.includes("@") || name.split("/").pop()!.includes(":") ? name : `${name}:latest`;
};

export async function host(cmd: string[]): Promise<string> {
  const proc = Bun.spawn([...ENTER_HOST, ...cmd], { stdout: "pipe", stderr: "ignore" });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out;
}

export function parseImages(listing: string, usedNames: Set<string>, usedDigests: Set<string>): Image[] {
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

async function volumes(): Promise<Volume[]> {
  const list: Volume[] = ((await k8sGet("/api/v1/persistentvolumes"))?.items ?? [])
    .map((pv: any) => ({
      namespace: pv.spec.claimRef?.namespace ?? "",
      claim: pv.spec.claimRef?.name ?? pv.metadata.name,
      path: pv.spec.local?.path ?? pv.spec.hostPath?.path ?? "",
      capacity: parseMem(pv.spec.capacity?.storage ?? ""),
      bytes: null,
    }))
    .filter((v: Volume) => v.path);
  if (!list.length) return list;
  const sizes = new Map((await host(["nice", "-n", "19", "du", "-sxB1", ...list.map((v) => v.path)])).split("\n").map((l) => l.split("\t").reverse() as [string, string]));
  for (const v of list) v.bytes = sizes.has(v.path) ? Number(sizes.get(v.path)) : null;
  return list.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
}

let report: Pick<DiskReport, "scannedAt" | "volumes" | "images" | "error"> = { scannedAt: 0, volumes: [], images: [] };
let scanning: Promise<void> | null = null;

function scan() {
  scanning ??= Promise.all([volumes(), images()])
    .then(([v, i]) => void (report = { scannedAt: Date.now(), volumes: v, images: i }))
    .catch((e) => void (report = { scannedAt: Date.now(), volumes: [], images: [], error: (e as Error).message }))
    .finally(() => (scanning = null));
  return scanning;
}

export const disk = {
  report: (): DiskReport => ({ available: config.hostAccess, scanning: !!scanning, ...report }),
  scan: () => void scan(),
  async prune() {
    const unused = (await images()).filter((i) => !i.used);
    if (unused.length) await host([...config.hostCtr, "images", "rm", "--sync", ...unused.flatMap((i) => i.refs)]);
    await scan();
    return { ok: true, removed: unused.length, bytes: unused.reduce((s, i) => s + i.bytes, 0) };
  },
  start() {
    if (!config.hostAccess) return;
    scan();
    setInterval(scan, config.diskScanInterval);
  },
};

export async function nodeShell() {
  const namespace = (await readFile(`${dirname(config.k8sTokenPath)}/namespace`, "utf-8")).trim();
  return { type: "exec", namespace, pod: process.env.HOSTNAME, command: [...ENTER_HOST, "bash", "-l"], label: `node ${config.nodeName}` };
}
