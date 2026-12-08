import { k8s } from "./k8s";
import { config } from "./config";

type Ingress = { namespace: string; hosts: string[]; healthPath: string; routes: { host: string; path: string; service?: string; port?: number }[] };
type Target = { namespace: string; path: string; backend?: string };

export function probeTargets(ingresses: Ingress[]) {
  const hosts = new Map<string, Target & { routes: (Ingress["routes"][number] & { namespace: string })[] }>();
  for (const ing of ingresses) {
    for (const host of ing.hosts) {
      if (host.includes("*")) continue;
      const cur = hosts.get(host);
      if (!cur) hosts.set(host, { namespace: ing.namespace, path: ing.healthPath, routes: [] });
      else if (cur.path === "/") cur.path = ing.healthPath;
    }
    for (const r of ing.routes) if (r.service && r.port) hosts.get(r.host)?.routes.push({ ...r, namespace: ing.namespace });
  }
  return new Map<string, Target>(
    [...hosts].map(([host, { namespace, path, routes }]) => {
      const r = routes.filter((r) => path.startsWith(r.path)).sort((a, b) => b.path.length - a.path.length)[0];
      return [host, r ? { namespace: r.namespace, path, backend: `http://${r.service}.${r.namespace}.svc.cluster.local:${r.port}` } : { namespace, path }];
    }),
  );
}

export const health = {
  async check() {
    const queue = probeTargets(await k8s.list("ingress")).entries();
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

async function ask(url: string, host: string) {
  const start = performance.now();
  try {
    const res = await fetch(url, {
      redirect: "manual",
      headers: { host, "user-agent": "lens-healthcheck/1.0 (+https://lens.pyxis3.ai)" },
      signal: AbortSignal.timeout(config.healthTimeout),
      tls: { rejectUnauthorized: false },
    });
    return { status: res.status, ok: answering(res), latency: Math.round(performance.now() - start) };
  } catch (e: any) {
    return { status: 0, ok: false, latency: Math.round(performance.now() - start), error: e.message?.slice(0, 80) as string | undefined };
  }
}

async function probe(host: string, { namespace, path, backend }: Target) {
  const [site, app] = await Promise.all([ask(`https://${host}${path}`, host), backend ? ask(backend + path, host) : null]);
  const appFault = app && !app.ok ? `app ${app.error ?? app.status}` : undefined;
  return { name: host.split(".")[0], host, namespace, ...site, ok: site.ok && !appFault, error: site.error ?? appFault };
}
