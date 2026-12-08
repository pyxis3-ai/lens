import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "fs/promises";
import { config } from "./config";
import { memo } from "./cache";

export class Refused extends Error {}

type Auth = { headers: Record<string, string>; tls?: { cert: string; key: string } };
type Cluster = { name: string; api: string; ws: string; auth: () => Promise<Auth> };

export const HOME = "local";
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const homeToken = memo(config.tokenCacheTTL, async () => (await readFile(config.k8sTokenPath, "utf-8")).trim());

const clusters = new Map<string, Cluster>([
  [
    HOME,
    {
      name: HOME,
      get api() {
        return config.k8sApi;
      },
      get ws() {
        return config.k8sWs;
      },
      auth: async () => ({
        headers: bearer(
          await homeToken().catch(() => {
            throw new Error("Lens has no Kubernetes token");
          }),
        ),
      }),
    },
  ],
]);

for (const path of config.kubeconfig.split(":").filter(Boolean)) {
  const file = (await Bun.file(path)
    .text()
    .then(Bun.YAML.parse)
    .catch((e) => console.error(`[kube] could not read the kubeconfig ${path}: ${e.message}`))) as any;
  const named = (list: any[], name: string) => list?.find((x) => x.name === name);
  const text = async (inline?: string, path?: string) => (inline ? Buffer.from(inline, "base64").toString() : path ? readFile(path, "utf-8") : "");
  for (const { name, context } of file?.contexts ?? []) {
    const api = named(file.clusters, context.cluster)?.cluster?.server?.replace(/\/$/, "");
    const user = named(file.users, context.user)?.user ?? {};
    if (!api || user.exec || user["auth-provider"] || clusters.has(name)) {
      console.error(`[kube] skipped the context ${name}: Lens signs in with a token or a client certificate, and each context needs its own name`);
      continue;
    }
    clusters.set(name, {
      name,
      api,
      ws: api.replace(/^http/, "ws"),
      auth: async () => {
        const token = user.token ?? (user.tokenFile ? (await readFile(user.tokenFile, "utf-8")).trim() : "");
        const [cert, key] = await Promise.all([text(user["client-certificate-data"], user["client-certificate"]), text(user["client-key-data"], user["client-key"])]);
        return { headers: token ? bearer(token) : {}, ...(cert && { tls: { cert, key } }) };
      },
    });
  }
}

const current = new AsyncLocalStorage<Cluster>();
export const cluster = () => current.getStore() ?? clusters.get(HOME)!;
export const clusterNames = () => [...clusters.keys()];
export function inCluster<T>(name: string | null | undefined, run: () => T): T {
  const target = clusters.get(name || HOME);
  if (!target) throw new Refused(`no cluster is called ${name}`);
  return current.run(target, run);
}

export async function kubeOptions(init: RequestInit = {}) {
  const { headers, tls } = await cluster().auth();
  const merged = new Headers(init.headers);
  for (const [name, value] of Object.entries(headers)) merged.set(name, value);
  return { ...init, headers: merged, tls: { rejectUnauthorized: false, ...tls } };
}

export const kube = async (path: string, init?: RequestInit) => fetch(cluster().api + path, (await kubeOptions(init)) as RequestInit);

export async function k8sRead(path: string): Promise<any> {
  const res = await kube(path);
  if (!res.ok) throw new Error(`Kubernetes answered ${res.status} for ${path}`);
  return res.json();
}

export const k8sGet = (path: string): Promise<any> => k8sRead(path).catch((e) => (console.error(`[k8s] ${(e as Error).message}`), null));

export async function k8sWrite(method: string, path: string, body?: any): Promise<{ ok: boolean; status: number; error?: string }> {
  try {
    const res = await kube(path, {
      method,
      headers: { "Content-Type": method === "PATCH" ? "application/strategic-merge-patch+json" : "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return { ok: true, status: res.status };
    const error = (await res.json().catch(() => null))?.message || `Kubernetes answered ${res.status}`;
    console.error(`[k8s] ${method} ${path} → ${res.status}`, error);
    return { ok: false, status: res.status, error };
  } catch (e) {
    return { ok: false, status: 0, error: (e as Error).message };
  }
}

export function parseCpu(v: string): number {
  if (!v) return 0;
  if (v.endsWith("n")) return parseInt(v) / 1e6;
  if (v.endsWith("m")) return parseFloat(v);
  return parseFloat(v) * 1000;
}

const UNITS: Record<string, number> = { Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40, k: 1e3, M: 1e6, G: 1e9, T: 1e12, m: 1e-3 };

export function parseMem(v: string): number {
  const unit = v?.match(/^([0-9.]+)([A-Za-z]+)$/);
  return unit ? parseFloat(unit[1]) * (UNITS[unit[2]] ?? 1) : parseFloat(v) || 0;
}
