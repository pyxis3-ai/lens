import { resolve } from "path";
import { config } from "./config";
import { k8s, k8sRead } from "./k8s";
import { security } from "./security";
import { nginx } from "./nginx";
import { store } from "./db";
import { addClient, removeClient, broadcast, acknowledgeAlert, dismissAlert, getThresholds, updateThreshold, startMonitoring } from "./monitoring";
import { startExec, execMessage, stopExec } from "./exec";
import { llm } from "./llm";
import { isIP } from "net";
import { disk, machine, nodeShell } from "./host";
import { locate } from "./geo";
import { searchLogs } from "./logs";
import { editable, resource } from "./resource";
import { bannable } from "./security";

function clampInt(val: string | null, fallback: number, min: number, max: number): number {
  const n = parseInt(val || String(fallback));
  return isNaN(n) ? fallback : Math.max(min, Math.min(max, n));
}

const GET_ROUTES: Record<string, () => unknown> = {
  "/api/health": () => ({ status: "ok" }),
  "/api/disk": () => disk.report(),
  "/api/machine": () => machine(),
  "/api/pvcs": () => k8s.pvcs(),
  "/api/deployments": () => k8s.deployments(),
  "/api/statefulsets": () => k8s.statefulsets(),
  "/api/ingresses": () => k8s.ingresses(),
  "/api/services": () => k8s.services(),
  "/api/daemonsets": () => k8s.daemonsets(),
  "/api/replicasets": () => k8s.replicasets(),
  "/api/cronjobs": () => k8s.cronjobs(),
  "/api/jobs": () => k8s.jobs(),
  "/api/configmaps": () => k8s.configmaps(),
  "/api/secrets": () => k8s.secrets(),
  "/api/certificates": () => k8s.certificates(),
  "/api/nodes": () => k8s.nodes(),
  "/api/security/ssh": () => security.sshAttacks(),
  "/api/security/stats": () => store.getAttackStats(),
  "/api/alerts/thresholds": () => getThresholds(),
};

function objectPath(kind: string | null, namespace: string | null, name: string | null) {
  const group = DESCRIBE_KINDS[kind || ""];
  return group && `${group[0] ? `/apis/${group[0]}/v1` : "/api/v1"}/namespaces/${encodeURIComponent(namespace || "")}/${group[1]}/${encodeURIComponent(name || "")}`;
}

const JAIL = /^[\w-]+$/;

const DESCRIBE_KINDS: Record<string, [string, string]> = {
  pod: ["", "pods"],
  deployment: ["apps", "deployments"],
  statefulset: ["apps", "statefulsets"],
  daemonset: ["apps", "daemonsets"],
  service: ["", "services"],
  configmap: ["", "configmaps"],
  secret: ["", "secrets"],
  pvc: ["", "persistentvolumeclaims"],
  ingress: ["networking.k8s.io", "ingresses"],
  cronjob: ["batch", "cronjobs"],
  job: ["batch", "jobs"],
};

const server = Bun.serve({
  port: config.port,
  reusePort: true,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    const q = url.searchParams;

    if (path === "/ws") {
      if ((server.upgrade as any)(req, { data: { type: "broadcast" } })) return;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }
    if (path === "/ws/exec") {
      const namespace = q.get("namespace") || "",
        pod = q.get("pod") || "",
        container = q.get("container") || "";
      if (!namespace || !pod || !container) return new Response("namespace, pod, and container required", { status: 400 });
      if ((server.upgrade as any)(req, { data: { type: "exec", namespace, pod, container, command: ["/bin/sh"], label: `${namespace}/${pod}:${container}` } })) return;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }
    if (path === "/ws/node") {
      if (!config.hostAccess) return new Response("Host access is off", { status: 404 });
      if ((server.upgrade as any)(req, { data: await nodeShell() })) return;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    if (config.apiSecret && path !== "/api/health") {
      const auth = req.headers.get("x-api-secret") || req.headers.get("authorization")?.replace("Bearer ", "");
      if (auth !== config.apiSecret) return new Response("Unauthorized", { status: 401 });
    }

    if (req.method === "GET") {
      if (path === "/api/logs") {
        const ns = q.get("namespace") || "",
          pod = q.get("pod") || "";
        if (!ns || !pod) return Response.json({ error: "namespace and pod required" }, { status: 400 });
        const lines = await k8s.podLogs(ns, pod, q.get("container") || undefined, clampInt(q.get("tail"), 200, 1, 5000));
        return Response.json({ namespace: ns, pod, lines });
      }
      if (path === "/api/events") return Response.json(await k8s.events(clampInt(q.get("limit"), 50, 1, 200)));
      if (path === "/api/security/nginx") return Response.json(await nginx.attacks(clampInt(q.get("lines"), 100, 1, 500)));
      if (path === "/api/llm") return Response.json(await llm.endpoints(q.get("force") === "1"));
      if (path === "/api/history") return Response.json(store.metricsHistory(clampInt(q.get("hours"), 24, 1, 24 * config.retentionDays)));
      if (path === "/api/security/bans" && config.hostAccess) return JAIL.test(q.get("jail") || "") ? Response.json(await security.bans(q.get("jail")!)) : Response.json([], { status: 400 });
      if (path === "/api/steal") return Response.json(store.stealHistory(clampInt(q.get("hours"), 24, 1, 24 * config.retentionDays)));
      if (path === "/api/describe") {
        const target = objectPath(q.get("kind"), q.get("namespace"), q.get("name"));
        if (!target) return Response.json({ error: "unknown kind" }, { status: 400 });
        const object = await k8sRead(target);
        return Response.json({ object, editable: editable(object), versions: store.edits(target) });
      }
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
      const { namespace, name, id } = body;
      const hasNsName = typeof namespace === "string" && !!namespace && typeof name === "string" && !!name;
      const hasId = typeof id === "string" && !!id;
      const bad = (error = "invalid params") => Response.json({ ok: false, error }, { status: 400 });

      if (path === "/api/pod/delete") return hasNsName ? Response.json(await k8s.deletePod(namespace, name)) : bad();
      if (path === "/api/pods/restarts/reset") {
        const result = await k8s.resetRestarts();
        broadcast("pods", await k8s.pods());
        return Response.json(result);
      }
      if (path === "/api/deployment/restart") return hasNsName ? Response.json(await k8s.restartDeployment(namespace, name)) : bad();
      if (path === "/api/deployment/scale") {
        if (!hasNsName) return bad();
        const r = parseInt(body.replicas);
        if (isNaN(r) || r < 0 || r > config.maxReplicas) return bad(`replicas must be 0-${config.maxReplicas}`);
        return Response.json(await k8s.scaleDeployment(namespace, name, r));
      }
      if (path === "/api/geo") return Array.isArray(body.ips) ? Response.json(await locate(body.ips.slice(0, 1000))) : bad();
      if (path === "/api/resource/save") {
        const target = objectPath(body.kind, namespace, name);
        return target && body.object ? Response.json(await resource.save(target, body.object)) : bad();
      }
      if (path === "/api/resource/restore") return Number.isInteger(body.version) ? Response.json(await resource.restore(body.version)) : bad();
      if (path === "/api/security/ban" && config.hostAccess && config.banJail) {
        const caller = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
        return bannable(body.ip, caller) ? Response.json(await security.ban(body.ip)) : bad("this address cannot be banned: it is private, invalid or your own");
      }
      if (path === "/api/security/unban" && config.hostAccess) return JAIL.test(body.jail) && isIP(body.ip) ? Response.json(await security.unban(body.jail, body.ip)) : bad();
      if (path === "/api/disk/scan" && config.hostAccess) return Response.json({ ok: true, started: disk.scan() });
      if (path === "/api/disk/prune" && config.hostAccess) return Response.json(await disk.prune());
      if (path === "/api/alerts/ack") return hasId ? Response.json(acknowledgeAlert(id)) : bad();
      if (path === "/api/alerts/dismiss") return hasId ? Response.json(dismissAlert(id)) : bad();
      if (path === "/api/alerts/thresholds") {
        return hasId ? Response.json(updateThreshold(id, body.warn, body.crit)) : bad();
      }
    }

    const distRoot = resolve(import.meta.dir, "..", "dist");
    const requestedPath = resolve(distRoot, "." + (path === "/" ? "/index.html" : path));
    if (!requestedPath.startsWith(distRoot)) return new Response("Forbidden", { status: 403 });
    const file = Bun.file(requestedPath);
    if (await file.exists()) return new Response(file, { headers: { "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" } });
    if (path.startsWith("/api/")) return Response.json({ error: "not found" }, { status: 404 });
    const index = Bun.file(`${distRoot}/index.html`);
    if (await index.exists()) return new Response(index, { headers: { "Cache-Control": "no-cache" } });

    return new Response("Not found", { status: 404 });
  },
  error: (e) => Response.json({ ok: false, error: e.message }, { status: 500 }),
  websocket: {
    open(ws: any) {
      if (ws.data?.type === "exec") startExec(ws);
      else addClient(ws);
    },
    close(ws: any) {
      if (ws.data?.type === "exec") stopExec(ws);
      else removeClient(ws);
    },
    message(ws: any, msg: any) {
      if (ws.data?.type === "exec") execMessage(ws, msg);
    },
  },
});

startMonitoring();
disk.start();
process.once("SIGTERM", () => void server.stop().then(() => process.exit(0)));
console.log(`Lens server running on http://localhost:${server.port}`);
