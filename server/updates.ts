import { config } from "./config";
import { memo } from "./cache";
import { disk, host, machine } from "./host";
import type { Finding } from "./insight";

const MANIFESTS = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");
const ask = (url: string, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(config.updateTimeout) });

async function registryDigest(image: string) {
  const [, named, repo, tag = "latest"] = image.match(/^(?:([^/]+[.:][^/]*)\/)?(.+?)(?::([^:/]+))?$/)!;
  const hub = !named || named === "docker.io";
  const path = hub && !repo.includes("/") ? `library/${repo}` : repo;
  const url = `https://${hub ? "registry-1.docker.io" : named}/v2/${path}/manifests/${tag}`;
  const head = (token?: string) => ask(url, { method: "HEAD", headers: { accept: MANIFESTS, ...(token && { authorization: `Bearer ${token}` }) } });
  let res = await head();
  if (res.status === 401) {
    const want = Object.fromEntries([...(res.headers.get("www-authenticate") ?? "").matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    if (!want.realm) return null;
    const grant = await (await ask(`${want.realm}?service=${encodeURIComponent(want.service ?? "")}&scope=${encodeURIComponent(want.scope ?? `repository:${path}:pull`)}`)).json();
    res = await head(grant.token ?? grant.access_token);
  }
  return res.ok ? res.headers.get("docker-content-digest") : null;
}

const known = new Map<string, { at: number; digest: string | null }>();
export async function newestBuilds(images: string[]) {
  const due = [...new Set(images)].filter((image) => Date.now() - (known.get(image)?.at ?? 0) > config.updateCheckInterval);
  for (let i = 0; i < due.length; i += 8) await Promise.all(due.slice(i, i + 8).map(async (image) => known.set(image, { at: Date.now(), digest: await registryDigest(image).catch(() => null) })));
  return new Map(images.map((image) => [image, known.get(image)?.digest]));
}

const k0sLatest = memo(config.updateCheckInterval, async () => (await (await ask("https://api.github.com/repos/k0sproject/k0s/releases/latest")).json()).tag_name as string | undefined);

export async function k0sNews(nodes: { name: string; version: string }[]) {
  const news: { node: string; message: string }[] = [];
  for (const node of nodes.filter((n) => n.version?.includes("+k0s"))) {
    const running = (config.hostAccess && node.name === config.nodeName && (await host(["k0s", "version"])).trim()) || node.version;
    const comparable = (version: string) => (/\+k0s\.\d+$/.test(running) ? version : version.split("+")[0]);
    const latest = await k0sLatest().catch(() => undefined);
    if (latest && comparable(latest).localeCompare(comparable(running), undefined, { numeric: true }) > 0) news.push({ node: node.name, message: `runs k0s ${running}, and ${latest} is out` });
  }
  return news;
}

export async function attention(nodes: { name: string; version: string }[]): Promise<Finding[]> {
  const out: Finding[] = [];
  const say = (level: Finding["level"], name: string, message: string) => out.push({ level, kind: "node", namespace: "", name, message });
  for (const { node, message } of await k0sNews(nodes)) say("warning", node, message);
  const server = await machine();
  if (!server) return out;
  const unused = disk.report().images.filter((image) => !image.used);
  if (server.updates) say("warning", config.nodeName, `has ${server.updates} package updates waiting`);
  if (server.rebootRequired) say("warning", config.nodeName, "needs a reboot to finish its updates");
  if (unused.length)
    say("info", config.nodeName, `keeps ${unused.length} unused images (${(unused.reduce((sum, image) => sum + image.bytes, 0) / 2 ** 30).toFixed(1)} GB); the disk panel removes them`);
  return out;
}
