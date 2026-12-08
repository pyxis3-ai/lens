import { config } from "./config";
import { k8s, k8sGet } from "./k8s";
import { metrics } from "./metrics";
import { steal } from "./steal";
import { security } from "./security";
import { health } from "./health";
import { nginx } from "./nginx";
import { store } from "./db";
import { disk, machine } from "./host";
import type { SystemMetrics, Alert, Steal } from "../src/lib/types";

const WS_CLIENTS = new Set<any>();
const LATEST = new Map<string, string>();

export function addClient(ws: any) {
  WS_CLIENTS.add(ws);
  for (const msg of LATEST.values()) ws.send(msg);
}
export function removeClient(ws: any) {
  WS_CLIENTS.delete(ws);
}

export function broadcast(type: string, data: any) {
  const msg = JSON.stringify({ type, data, ts: Date.now() });
  LATEST.set(type, msg);
  for (const ws of WS_CLIENTS) {
    try {
      ws.send(msg);
    } catch {
      WS_CLIENTS.delete(ws);
    }
  }
}

interface Threshold {
  warn: number;
  crit: number;
}

const thresholds: Record<string, Threshold> = {
  cpu: { warn: 75, crit: 90 },
  memory: { warn: 85, crit: 95 },
  disk: { warn: 80, crit: 95 },
  swap: { warn: 50, crit: 80 },
  load: { warn: 200, crit: 400 },
  steal: { warn: 10, crit: 20 },
};
for (const [id, t] of Object.entries(store.getThresholds())) thresholds[id] = t;

export function getThresholds() {
  return { ...thresholds };
}

export function updateThreshold(id: string, warnValue: unknown, critValue: unknown): { ok: boolean } {
  if (!thresholds[id]) return { ok: false };
  const warn = Math.max(0, parseFloat(String(warnValue)) || 0);
  const crit = Math.max(0, parseFloat(String(critValue)) || 0);
  thresholds[id] = { warn, crit };
  store.saveThreshold(id, warn, crit);
  return { ok: true };
}

const activeAlerts = new Map<string, Alert>();
const acknowledgedIds = new Set<string>();

const notified = new Set<string>();

function fire(id: string, level: "warning" | "critical", message: string) {
  if (activeAlerts.has(id) || acknowledgedIds.has(id)) return;
  activeAlerts.set(id, { id, level, message, ts: Date.now(), resolved: false, acknowledged: false });
  console.log(`[ALERT ${level.toUpperCase()}] ${message}`);
  setTimeout(() => {
    if (activeAlerts.get(id)?.message !== message) return;
    notified.add(id);
    notify(`${level === "critical" ? "🔴" : "⚠️"} ${level.toUpperCase()}: ${message}`);
  }, config.alertNotifyDelay);
}

function resolve(id: string) {
  const alert = activeAlerts.get(id);
  if (!alert) return;
  activeAlerts.delete(id);
  acknowledgedIds.delete(id);
  if (notified.delete(id)) notify(`✅ RESOLVED: ${alert.message}`);
}

export function acknowledgeAlert(id: string): { ok: boolean } {
  const alert = activeAlerts.get(id);
  if (!alert) return { ok: false };
  alert.acknowledged = true;
  acknowledgedIds.add(id);
  broadcast("alerts", getActiveAlerts());
  return { ok: true };
}

export function dismissAlert(id: string): { ok: boolean } {
  if (!activeAlerts.delete(id)) return { ok: false };
  acknowledgedIds.add(id);
  broadcast("alerts", getActiveAlerts());
  return { ok: true };
}

async function notify(text: string) {
  const { url, room, token } = config.alertMatrix;
  const sends = [
    config.alertWebhook &&
      fetch(config.alertWebhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text }), signal: AbortSignal.timeout(config.webhookTimeout) }),
    url &&
      room &&
      token &&
      fetch(`${url}/_matrix/client/v3/rooms/${encodeURIComponent(room)}/send/m.room.message/${crypto.randomUUID()}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ msgtype: "m.text", body: text }),
        signal: AbortSignal.timeout(config.webhookTimeout),
      }),
  ].filter(Boolean) as Promise<Response>[];
  for (const result of await Promise.allSettled(sends)) {
    if (result.status === "rejected") console.error("[alert] notification failed:", (result.reason as Error).message);
    else if (!result.value.ok) console.error("[alert] notification refused:", result.value.status);
  }
}

function levelCheck(prefix: string, value: number, th: Threshold, msg: string) {
  if (value > th.crit) fire(`${prefix}-crit`, "critical", msg);
  else if (value > th.warn) fire(`${prefix}-warn`, "warning", msg);
  else {
    resolve(`${prefix}-crit`);
    resolve(`${prefix}-warn`);
  }
}

function evaluateAlerts(system: SystemMetrics, pods: any[]) {
  if (!system) return;

  const t = thresholds;
  const loadPct = system.cpu.cores > 0 ? (system.cpu.load15 / system.cpu.cores) * 100 : 0;

  levelCheck("cpu", system.cpu.percent, t.cpu, `CPU at ${system.cpu.percent}%`);
  levelCheck("mem", system.memory.percent, t.memory, `Memory at ${system.memory.percent}%`);
  levelCheck("disk", system.disk.percent, t.disk, `Disk at ${system.disk.percent}%`);
  levelCheck("load", loadPct, t.load, `Load ${system.cpu.load15} (${loadPct.toFixed(0)}% of ${system.cpu.cores} cores)`);
  levelCheck("swap", system.swap.percent, t.swap, `Swap at ${system.swap.percent}%`);
  if (system.cpu.steal) levelCheck("steal", system.cpu.steal.percent, t.steal, stealMessage(system.cpu.steal));

  if (!pods?.length) return;

  const names = (list: any[]) =>
    list
      .map((p) => p.name)
      .slice(0, 3)
      .join(", ");
  const notReady = pods.filter((p) => p.status !== "Running" || !p.ready);
  if (notReady.length) fire("pods-notready", "warning", `${notReady.length} pods not ready: ${names(notReady)}`);
  else resolve("pods-notready");

  const oomPods = pods.filter((p) => p.lastTermination?.reason === "OOMKilled" && !(p.status === "Running" && p.ready));
  if (oomPods.length) fire("pods-oom", "critical", `OOMKilled: ${names(oomPods)}`);
  else resolve("pods-oom");

  const crashLoop = pods.filter((p) => p.restarts > config.crashLoopThreshold);
  if (crashLoop.length)
    fire(
      "pods-crash",
      "warning",
      `Crash looping: ${crashLoop
        .map((p) => `${p.name}(${p.restarts})`)
        .slice(0, 3)
        .join(", ")}`,
    );
  else resolve("pods-crash");

  const noLimits = pods.filter((p) => p.containers?.some((c: any) => !c.limits?.memory && !c.limits?.cpu));
  if (noLimits.length > config.noLimitsThreshold) fire("pods-nolimits", "warning", `${noLimits.length} pods without resource limits`);
  else resolve("pods-nolimits");
}

function stealMessage(s: Steal): string {
  return `The hypervisor took ${s.percent}% of CPU time over the last ${config.stealWindow / 60_000} min; longest pause ${s.longestMs} ms`;
}

export function stealCondition(s: Steal, warn: number, previous: string, now: string) {
  const status = s.percent > warn ? "True" : "False";
  return {
    type: "CPUSteal",
    status,
    reason: status === "True" ? "HypervisorStealHigh" : "HypervisorStealNormal",
    message: stealMessage(s),
    lastHeartbeatTime: now,
    ...(status !== previous && { lastTransitionTime: now }),
  };
}

let publishedSteal: string | null = null;
let stealPublishing = !!config.nodeName;

async function publishSteal(s: Steal) {
  const node = `/api/v1/nodes/${encodeURIComponent(config.nodeName)}`;
  publishedSteal ??= (await k8sGet(node))?.status?.conditions?.find((c: any) => c.type === "CPUSteal")?.status ?? "";
  const condition = stealCondition(s, thresholds.steal.warn, publishedSteal!, new Date().toISOString());
  const res = await k8s.patchNodeStatus(config.nodeName, { conditions: [condition] });
  if (res.ok) publishedSteal = condition.status;
  else if (res.status === 403 || res.status === 404) {
    stealPublishing = false;
    console.error(`[steal] stopped writing the CPUSteal condition on node ${config.nodeName}: ${res.data?.message || res.status}`);
  }
}

function getActiveAlerts(): Alert[] {
  return [...activeAlerts.values()];
}

async function checkCertExpiry() {
  for (const cert of await k8s.certificates()) {
    if (!cert.notAfter) continue;
    const daysLeft = Math.floor((new Date(cert.notAfter).getTime() - Date.now()) / 86400_000);
    if (daysLeft < config.certCritDays) fire(`cert-${cert.name}-crit`, "critical", `Cert ${cert.name} expires in ${daysLeft}d`);
    else if (daysLeft < config.certWarnDays) fire(`cert-${cert.name}-warn`, "warning", `Cert ${cert.name} expires in ${daysLeft}d`);
    else {
      resolve(`cert-${cert.name}-crit`);
      resolve(`cert-${cert.name}-warn`);
    }
  }
}

function loop(interval: number, fn: () => Promise<unknown>, label: string) {
  const tick = () =>
    fn()
      .catch((e) => console.error(`[monitoring] ${label}:`, e))
      .finally(() => setTimeout(tick, interval));
  tick();
}

let lastAttackTs = 0;
let minute: SystemMetrics[] = [];

async function evaluateHost() {
  const backups = disk.report().backups;
  if (backups?.suspended) fire("backup-suspended", "warning", `Backups are switched off: ${backups.cronJob} is suspended${backups.lastRun ? `, last run ${backups.lastRun.slice(0, 10)}` : ""}`);
  else resolve("backup-suspended");
  const m = await machine();
  if (m?.rebootRequired) fire("reboot-required", "warning", "The server needs a reboot to finish its updates");
  else resolve("reboot-required");
}

export function startMonitoring() {
  loop(
    config.systemInterval,
    async () => {
      const system = await metrics.system();
      broadcast("system", system);
      minute.push(system);
      if (minute.length * config.systemInterval < 60_000) return;
      const mean = (of: (s: SystemMetrics) => number) => minute.reduce((sum, s) => sum + of(s), 0) / minute.length;
      store.saveMetrics({
        cpu: mean((s) => s.cpu.percent),
        memory: mean((s) => s.memory.percent),
        disk: mean((s) => s.disk.percent),
        load: mean((s) => s.cpu.load1),
        rx: mean((s) => s.network.rxRate),
        tx: mean((s) => s.network.txRate),
      });
      minute = [];
    },
    "system",
  );

  loop(
    config.podsInterval,
    async () => {
      const [pods, sec, sys] = await Promise.all([k8s.pods(), security.summary(), metrics.system()]);
      broadcast("pods", pods);
      broadcast("security", sec);
      evaluateAlerts(sys, pods);
      await evaluateHost();
      broadcast("alerts", getActiveAlerts());
    },
    "pods",
  );

  loop(
    config.healthInterval,
    async () => {
      const [h, n] = await Promise.all([health.check(), nginx.analyze()]);
      broadcast("health", h);
      broadcast("nginx", n);
    },
    "health",
  );

  loop(
    config.attackStoreInterval,
    async () => {
      const { attacks } = await nginx.attacks(50);
      const fresh = attacks.filter((a) => {
        const ts = new Date(a.time).getTime();
        return !isNaN(ts) && ts > lastAttackTs;
      });
      for (const a of fresh) store.saveAttack(a);
      if (fresh.length) lastAttackTs = Math.max(...fresh.map((a) => new Date(a.time).getTime()));
    },
    "attacks",
  );

  loop(config.certCheckInterval, checkCertExpiry, "cert");

  loop(
    config.stealInterval,
    async () => {
      const s = await steal.sample();
      if (s && stealPublishing) await publishSteal(s);
    },
    "steal",
  );
}
