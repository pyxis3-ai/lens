import { k8s } from "./k8s";
import { config } from "./config";

export function probeTargets(ingresses: { namespace: string; hosts: string[]; healthPath: string }[]) {
  const hosts = new Map<string, { namespace: string; path: string }>();
  for (const ing of ingresses) {
    for (const host of ing.hosts) {
      if (host.includes("*")) continue;
      const cur = hosts.get(host);
      if (!cur) hosts.set(host, { namespace: ing.namespace, path: ing.healthPath });
      else if (ing.healthPath !== "/" && cur.path === "/") cur.path = ing.healthPath;
    }
  }
  return hosts;
}

export const health = {
  async check() {
    const queue = probeTargets(await k8s.ingresses()).entries();
    const results: Awaited<ReturnType<typeof probe>>[] = [];
    await Promise.all(
      Array.from({ length: config.healthConcurrency }, async () => {
        for (const entry of queue) results.push(await probe(...entry));
      }),
    );

    return results.sort((a, b) => a.host.localeCompare(b.host));
  },
};

export const answering = (res: Response) => res.status < 500 || (res.status === 503 && res.headers.has("retry-after"));

async function probe(host: string, { namespace, path }: { namespace: string; path: string }) {
  const url = `https://${host}${path}`;
  const start = performance.now();
  try {
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": "lens-healthcheck/1.0 (+https://lens.pyxis3.ai)" },
      signal: AbortSignal.timeout(config.healthTimeout),
      tls: { rejectUnauthorized: false },
    });
    return { name: host.split(".")[0], host, namespace, status: res.status, ok: answering(res), latency: Math.round(performance.now() - start) };
  } catch (e: any) {
    return { name: host.split(".")[0], host, namespace, status: 0, ok: false, latency: Math.round(performance.now() - start), error: e.message?.slice(0, 80) };
  }
}
