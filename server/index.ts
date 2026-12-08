import { resolve as resolveFile } from "path";
import { isIP } from "net";
import { config } from "./config";
import { cluster, clusterNames, HOME, inCluster, k8sRead, Refused } from "./kube";
import { objectPath, ownerKind, resolve } from "./kinds";
import { USED_BY_PODS } from "./insight";
import { k8s } from "./k8s";
import { security, bannable } from "./security";
import { nginx } from "./nginx";
import { store } from "./db";
import { addClient, removeClient, broadcast, acknowledgeAlert, dismissAlert, getThresholds, updateThreshold, startMonitoring } from "./monitoring";
import { startExec, execMessage, stopExec } from "./exec";
import { llm } from "./llm";
import { disk, machine, nodeShell } from "./host";
import { locate } from "./geo";
import { searchLogs } from "./logs";
import { editable, resource } from "./resource";

function clampInt(val: string | null, fallback: number, min: number, max: number): number {
  const n = parseInt(val || String(fallback));
  return isNaN(n) ? fallback : Math.max(min, Math.min(max, n));
}

const GET_ROUTES: Record<string, () => unknown> = {
  "/api/health": () => ({ status: "ok" }),
  "/api/clusters": () => clusterNames(),
  "/api/disk": () => disk.report(),
  "/api/machine": () => machine(),
  "/api/security/ssh": () => security.sshAttacks(),
  "/api/security/stats": () => store.getAttackStats(),
  "/api/alerts/thresholds": () => getThresholds(),
  "/api/xray": () => k8s.xray(),
  "/api/scan": () => k8s.scan(),
};

const THIS_SERVER = ["/api/health", "/api/clusters", "/api/disk", "/api/machine", "/api/security", "/api/geo", "/api/llm", "/api/history", "/api/steal", "/api/logs/search", "/api/alerts", "/ws/node"];
const FORWARD = /^\/forward\/([^/]+)\/(pod|service)\/([^/]+)\/([^/]+)\/(\d+)(\/.*)?$/;
const JAIL = /^[\w-]+$/;

async function describe(id: string | null, namespace: string | null, name: string | null) {
  const kind = await resolve(id);
  if (kind.get) return { object: await kind.get(namespace || "", name || ""), editable: null, versions: [] };
  const target = objectPath(kind, namespace, name);
  const object = await k8sRead(target);
  return {
    object,
    editable: editable(object),
    versions: resource.versions(target),
    owner: ownerKind(object),
    usedBy: USED_BY_PODS.includes(id!) ? await k8s.usedBy(id!, namespace!, name!) : undefined,
  };
}

const server: Bun.Server<any> = Bun.serve({
  port: config.port,
  reusePort: true,
  fetch(req): Promise<Response | undefined> {
    const url = new URL(req.url);
    const forward = url.pathname.match(FORWARD);
    const thisServer = THIS_SERVER.some((p) => url.pathname.startsWith(p));
    return inCluster(forward?.[1] ?? (thisServer ? HOME : req.headers.get("x-lens-cluster") || url.searchParams.get("cluster")), () => answer(req, url, forward));
  },
  error: (e) => Response.json({ ok: false, error: e.message }, { status: e instanceof Refused ? 400 : 500 }),
  websocket: {
    open(ws: any) {
      if (ws.data.type === "exec") inCluster(ws.data.cluster, () => startExec(ws));
      else addClient(ws);
    },
    close(ws: any) {
      if (ws.data.type === "exec") stopExec(ws);
      else removeClient(ws);
    },
    message(ws: any, msg: any) {
      if (ws.data.type === "exec") execMessage(ws, msg);
    },
  },
});

async function answer(req: Request, url: URL, forward: RegExpMatchArray | null): Promise<Response | undefined> {
  const path = url.pathname;
  const q = url.searchParams;
  const upgrade = (data: object): Response | undefined =>
    (server.upgrade as any)(req, { data: { cluster: cluster().name, ...data } }) ? undefined : new Response("WebSocket upgrade failed", { status: 400 });

  if (path.startsWith("/ws")) {
    const origin = req.headers.get("origin");
    if (origin && ![req.headers.get("host"), req.headers.get("x-forwarded-host")].includes(new URL(origin).host)) return new Response("Forbidden", { status: 403 });
    if (path === "/ws") return upgrade({ type: "broadcast" });
    if (path === "/ws/node") return config.hostAccess ? upgrade(await nodeShell()) : new Response("Host access is off", { status: 404 });
    if (path === "/ws/exec" || path === "/ws/attach") {
      const [namespace, pod, container] = ["namespace", "pod", "container"].map((k) => q.get(k) || "");
      if (!namespace || !pod || !container) return new Response("namespace, pod, and container required", { status: 400 });
      return upgrade({ type: "exec", namespace, pod, container, command: path === "/ws/exec" ? ["/bin/sh"] : undefined, label: `${namespace}/${pod}:${container}` });
    }
  }

  if (config.apiSecret && path !== "/api/health") {
    const auth = req.headers.get("x-api-secret") || req.headers.get("authorization")?.replace("Bearer ", "");
    if (auth !== config.apiSecret) return new Response("Unauthorized", { status: 401 });
  }

  if (forward) {
    const [, , type, namespace, name, port, rest] = forward;
    return rest ? k8s.forward(req, type, namespace, name, port, rest + url.search) : Response.redirect(`${path}/${url.search}`, 307);
  }

  if (req.method === "GET") {
    if (path === "/api/list") return Response.json(await k8s.list(q.get("kind")));
    if (path === "/api/describe") return Response.json(await describe(q.get("kind"), q.get("namespace"), q.get("name")));
    if (path === "/api/logs") {
      const ns = q.get("namespace") || "",
        pod = q.get("pod") || "";
      if (!ns || !pod) return Response.json({ error: "namespace and pod required" }, { status: 400 });
      const lines = await k8s.podLogs(ns, pod, {
        container: q.get("container") || "",
        tail: clampInt(q.get("tail"), 200, 1, 5000),
        previous: q.get("previous") === "1",
        timestamps: q.get("timestamps") === "1",
      });
      return Response.json({ namespace: ns, pod, lines });
    }
    if (path === "/api/events") return Response.json(await k8s.events(clampInt(q.get("limit"), 50, 1, 200)));
    if (path === "/api/security/nginx") return Response.json(await nginx.attacks(clampInt(q.get("lines"), 100, 1, 500)));
    if (path === "/api/llm") return Response.json(await llm.endpoints(q.get("force") === "1"));
    if (path === "/api/history") return Response.json(store.metricsHistory(clampInt(q.get("hours"), 24, 1, 24 * config.retentionDays)));
    if (path === "/api/security/bans" && config.hostAccess) return JAIL.test(q.get("jail") || "") ? Response.json(await security.bans(q.get("jail")!)) : Response.json([], { status: 400 });
    if (path === "/api/steal") return Response.json(store.stealHistory(clampInt(q.get("hours"), 24, 1, 24 * config.retentionDays)));
    if (path === "/api/logs/search") {
      const namespace = q.get("namespace") || "";
      if (!q.get("q") || !/^[a-z0-9-]*$/.test(namespace)) return Response.json([], { status: 400 });
      return Response.json(await searchLogs(q.get("q")!, namespace));
    }
    const producer = GET_ROUTES[path];
    if (producer) return Response.json(await producer());
  }

  if (req.method === "POST") {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }
    const { kind, namespace, name, id } = body;
    const hasId = typeof id === "string" && !!id;
    const bad = (error = "invalid params") => Response.json({ ok: false, error }, { status: 400 });

    if (path === "/api/resource/save") return body.object ? Response.json(await resource.save(objectPath(await resolve(kind), namespace, name), body.object)) : bad();
    if (path === "/api/resource/restore") return Number.isInteger(body.version) ? Response.json(await resource.restore(body.version)) : bad();
    if (path === "/api/resource/delete") return Response.json(await k8s.remove(kind, namespace, name, body.now === true));
    if (path === "/api/workload/restart") return Response.json(await k8s.restart(kind, namespace, name));
    if (path === "/api/workload/scale") {
      const r = parseInt(body.replicas);
      if (isNaN(r) || r < 0 || r > config.maxReplicas) return bad(`replicas must be 0-${config.maxReplicas}`);
      return Response.json(await k8s.scale(kind, namespace, name, r));
    }
    if (path === "/api/replicaset/rollback") return Response.json(await resource.rollback(namespace, name));
    if (path === "/api/cronjob/trigger") return Response.json(await k8s.trigger(namespace, name));
    if (path === "/api/node/cordon") return Response.json(await k8s.cordon(name, body.on === true));
    if (path === "/api/node/drain") return Response.json(await k8s.drain(name));
    if (path === "/api/pods/restarts/reset") {
      const result = await k8s.resetRestarts();
      broadcast("pods", await k8s.pods(), cluster().name);
      return Response.json(result);
    }
    if (path === "/api/geo") return Array.isArray(body.ips) ? Response.json(await locate(body.ips.slice(0, 1000))) : bad();
    if (path === "/api/security/ban" && config.hostAccess && config.banJail) {
      const caller = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
      return bannable(body.ip, caller) ? Response.json(await security.ban(body.ip)) : bad("this address cannot be banned: it is private, invalid or your own");
    }
    if (path === "/api/security/unban" && config.hostAccess) return JAIL.test(body.jail) && isIP(body.ip) ? Response.json(await security.unban(body.jail, body.ip)) : bad();
    if (path === "/api/disk/scan" && config.hostAccess) return Response.json({ ok: true, started: disk.scan() });
    if (path === "/api/disk/prune" && config.hostAccess) return Response.json(await disk.prune());
    if (path === "/api/alerts/ack") return hasId ? Response.json(acknowledgeAlert(id)) : bad();
    if (path === "/api/alerts/dismiss") return hasId ? Response.json(dismissAlert(id)) : bad();
    if (path === "/api/alerts/thresholds") return hasId ? Response.json(updateThreshold(id, body.warn, body.crit)) : bad();
  }

  const distRoot = resolveFile(import.meta.dir, "..", "dist");
  const requestedPath = resolveFile(distRoot, "." + (path === "/" ? "/index.html" : path));
  if (!requestedPath.startsWith(distRoot)) return new Response("Forbidden", { status: 403 });
  const file = Bun.file(requestedPath);
  if (await file.exists()) return new Response(file, { headers: { "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" } });
  if (path.startsWith("/api/")) return Response.json({ error: "not found" }, { status: 404 });
  const index = Bun.file(`${distRoot}/index.html`);
  if (await index.exists()) return new Response(index, { headers: { "Cache-Control": "no-cache" } });

  return new Response("Not found", { status: 404 });
}

startMonitoring();
disk.start();
process.once("SIGTERM", () => void server.stop().then(() => process.exit(0)));
console.log(`Lens server running on http://localhost:${server.port}`);
