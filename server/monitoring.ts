import { config } from "./config";
import { k8s } from "./k8s";
import { HOME, inCluster, k8sGet, kube } from "./kube";
import { metrics } from "./metrics";
import { steal } from "./steal";
import { security } from "./security";
import { health } from "./health";
import { nginx } from "./nginx";
import { store } from "./db";
import { backupJob, machine } from "./host";
import { k0sNews } from "./updates";
import type { SystemMetrics, Alert, Steal } from "../src/lib/types";

const WS_CLIENTS = new Set<any>();
const LATEST = new Map<string, { to: string | null; msg: string }>();
const PER_CLUSTER = "pods";

async function podsOf(cluster: string) {
  try {
    broadcast("pods", await inCluster(cluster, () => k8s.pods()), cluster);
  } catch (e) {
    console.error(`[monitoring] pods of ${cluster}:`, (e as Error).message);
  }
}

export function addClient(ws: any) {
  WS_CLIENTS.add(ws);
  for (const { to, msg } of LATEST.values()) if (!to || to === ws.data.cluster) ws.send(msg);
  if (ws.data.cluster !== HOME) void podsOf(ws.data.cluster);
}
export const removeClient = (ws: any) => WS_CLIENTS.delete(ws);

function broadcast(type: string, data: any, cluster = HOME) {
  const msg = JSON.stringify({ type, data, ts: Date.now() });
  const to = type === PER_CLUSTER ? cluster : null;
  LATEST.set(`${to}/${type}`, { to, msg });
  for (const ws of WS_CLIENTS) {
    if (to && ws.data.cluster !== to) continue;
    try {
      ws.send(msg);
    } catch {
      WS_CLIENTS.delete(ws);
    }
  }
}

type Threshold = { warn: number; crit: number };

const thresholds: Record<string, Threshold> = {
  cpu: { warn: 75, crit: 90 },
  memory: { warn: 85, crit: 95 },
  disk: { warn: 80, crit: 95 },
  swap: { warn: 50, crit: 80 },
  load: { warn: 200, crit: 400 },
  steal: { warn: 10, crit: 20 },
};
for (const [id, t] of Object.entries(store.getThresholds())) thresholds[id] = t;

export const getThresholds = () => ({ ...thresholds });

export function updateThreshold(id: string, warnValue: unknown, critValue: unknown): { ok: boolean; error?: string } {
  if (!thresholds[id]) return { ok: false, error: "no such threshold" };
  const [warn, crit] = [warnValue, critValue];
  if (typeof warn !== "number" || typeof crit !== "number" || !(warn >= 0) || !(crit >= warn)) return { ok: false, error: "warn and crit must be numbers, and warn not above crit" };
  thresholds[id] = { warn, crit };
  store.saveThreshold(id, warn, crit);
  return { ok: true };
}

const activeAlerts = new Map<string, Omit<Alert, "dismissed">>();
const dismissedIds = new Set(store.kept<string[]>("dismissed"));
const saveDismissed = () => store.keep("dismissed", [...dismissedIds]);

function fire(id: string, level: "warning" | "critical", message: string) {
  const active = activeAlerts.get(id);
  if (active) return void (active.message = message);
  const alert = { id, level, message, ts: Date.now() };
  activeAlerts.set(id, alert);
  console.log(`[ALERT ${level.toUpperCase()}] ${message}`);
  setTimeout(() => {
    if (activeAlerts.get(id) === alert && !dismissedIds.has(id) && store.markNotified(id, alert.message)) notify(`${level === "critical" ? "🔴" : "⚠️"} ${level.toUpperCase()}: ${alert.message}`);
  }, config.alertNotifyDelay);
}

function resolve(id: string, replaced = false) {
  activeAlerts.delete(id);
  if (dismissedIds.delete(id)) saveDismissed();
  const message = store.clearNotified(id);
  if (message && !replaced) notify(`✅ RESOLVED: ${message}`);
}

export function dismissAlert(id: string, dismissed: boolean): { ok: boolean; error?: string } {
  if (!activeAlerts.has(id)) return { ok: false, error: "that alert is gone" };
  if (dismissed) dismissedIds.add(id);
  else dismissedIds.delete(id);
  saveDismissed();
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

function level(prefix: string, crit: boolean, warn: boolean, msg: string) {
  if (crit || warn) {
    if (!crit && dismissedIds.has(`${prefix}-crit`)) dismissedIds.add(`${prefix}-warn`);
    resolve(`${prefix}-${crit ? "warn" : "crit"}`, true);
    fire(`${prefix}-${crit ? "crit" : "warn"}`, crit ? "critical" : "warning", msg);
  } else {
    resolve(`${prefix}-crit`);
    resolve(`${prefix}-warn`);
  }
}
const raised = (id: string) => activeAlerts.has(id) || dismissedIds.has(id);
function levelCheck(prefix: string, value: number, { warn, crit }: Threshold, msg: string) {
  const held = raised(`${prefix}-crit`);
  level(prefix, value > crit * (held ? config.alertClearRatio : 1), value > warn * (held || raised(`${prefix}-warn`) ? config.alertClearRatio : 1), msg);
}
const when = (id: string, on: boolean, severity: "warning" | "critical", msg: string) => (on ? fire(id, severity, msg) : resolve(id));
const first = (pods: any[], of = (p: any) => p.name) => pods.slice(0, 3).map(of).join(", ") + (pods.length > 3 ? ` and ${pods.length - 3} more` : "");

function evaluateAlerts(system: SystemMetrics, pods: any[]) {
  const t = thresholds;
  const loadPct = system.cpu.cores > 0 ? (system.cpu.load15 / system.cpu.cores) * 100 : 0;

  if (minuteCpu !== null) levelCheck("cpu", minuteCpu, t.cpu, `CPU at ${minuteCpu.toFixed(1)}% over the last minute`);
  levelCheck("mem", system.memory.percent, t.memory, `Memory at ${system.memory.percent}%`);
  levelCheck("disk", system.disk.percent, t.disk, `Disk at ${system.disk.percent}%`);
  levelCheck("load", loadPct, t.load, `Load ${system.cpu.load15} (${loadPct.toFixed(0)}% of ${system.cpu.cores} cores)`);
  levelCheck("swap", system.swap.percent, t.swap, `Swap at ${system.swap.percent}%`);
  if (system.cpu.steal) levelCheck("steal", system.cpu.steal.percent, t.steal, stealMessage(system.cpu.steal));

  if (!pods?.length) return;

  const notReady = pods.filter((p) => p.status !== "Succeeded" && (p.status !== "Running" || !p.ready));
  when("pods-notready", !!notReady.length, "warning", `${notReady.length} pods not ready: ${first(notReady)}`);
  const oomPods = pods.filter((p) => p.lastTermination?.reason === "OOMKilled" && !(p.status === "Running" && p.ready));
  when("pods-oom", !!oomPods.length, "critical", `OOMKilled: ${first(oomPods)}`);
  const crashLoop = pods.filter((p) => p.reason === "CrashLoopBackOff");
  when("pods-crash", !!crashLoop.length, "warning", `Crash looping: ${first(crashLoop, (p) => `${p.name}(${p.restarts})`)}`);
}

const stealMessage = (s: Steal) => `The hypervisor took ${s.percent}% of CPU time over the last ${config.stealWindow / 60_000} min; longest pause ${s.longestMs} ms`;

function stealCondition(s: Steal, warn: number, previous: string, now: string) {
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
    console.error(`[steal] stopped writing the CPUSteal condition on node ${config.nodeName}: ${res.error}`);
  }
}

const getActiveAlerts = (): Alert[] => [...activeAlerts.values()].map((a) => ({ ...a, dismissed: dismissedIds.has(a.id) }));

async function checkCertExpiry() {
  const certs = new Map<string, any>((await k8s.list("certificate")).filter((c: any) => c.notAfter).map((c: any) => [`cert-${c.namespace}/${c.name}`, c]));
  for (const [id, cert] of certs) {
    const daysLeft = Math.floor((new Date(cert.notAfter).getTime() - Date.now()) / 86400_000);
    level(id, daysLeft < config.certCritDays, daysLeft < config.certWarnDays, `Cert ${cert.namespace}/${cert.name} expires in ${daysLeft}d`);
  }
  if (config.backupCronJob) {
    const job = await backupJob();
    const hours = (Date.now() - Date.parse(job?.status?.lastSuccessfulTime ?? "")) / 3600_000;
    const fault = !job ? "cannot be read" : job.spec.suspend || hours < config.backupMaxAgeHours ? "" : `has not succeeded ${hours ? `for ${Math.round(hours)} hours` : "yet"}`;
    when("backup", !!fault, "critical", `The backup job ${config.backupCronJob} ${fault}`);
  }
  const [news] = await k0sNews(await k8s.list("node"));
  when("k0s-update", !!news, "warning", `${news?.node} ${news?.message}`);
  for (const id of activeAlerts.keys()) if (id.startsWith("cert-") && !certs.has(id.replace(/-(crit|warn)$/, ""))) resolve(id);
}

function loop(interval: number, fn: () => Promise<unknown>, label: string) {
  const tick = () =>
    fn()
      .catch((e) => console.error(`[monitoring] ${label}:`, e))
      .finally(() => setTimeout(tick, interval));
  tick();
}

let lastAttackTs = store.lastAttack() * 1000;
let minute: SystemMetrics[] = [];
let minuteCpu: number | null = null;
let latest: SystemMetrics | null = null;

const evaluateHost = async () => when("reboot-required", !!(await machine())?.rebootRequired, "warning", "The server needs a reboot to finish its updates");

export function startMonitoring() {
  loop(
    config.systemInterval,
    async () => {
      const system = (latest = await metrics.system());
      broadcast("system", system);
      minute.push(system);
      if (minute.length * config.systemInterval < 60_000) return;
      const mean = (of: (s: SystemMetrics) => number) => minute.reduce((sum, s) => sum + of(s), 0) / minute.length;
      minuteCpu = mean((s) => s.cpu.percent);
      store.saveMetrics({
        cpu: minuteCpu,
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
      const quiet = (what: string) => (e: Error) => (console.error(`[monitoring] ${what}:`, e.message), null);
      const [pods, sec] = await Promise.all([k8s.pods().catch(quiet("pods")), security.summary().catch(quiet("security"))]);
      when("kubernetes", !pods, "critical", "Kubernetes does not answer Lens, so the pods shown are the last ones it gave");
      if (pods) broadcast("pods", pods);
      if (sec) broadcast("security", sec);
      if (latest) evaluateAlerts(latest, pods ?? []);
      await evaluateHost();
      broadcast("alerts", getActiveAlerts());
      for (const cluster of new Set([...WS_CLIENTS].map((ws) => ws.data.cluster as string))) if (cluster !== HOME) await podsOf(cluster);
    },
    "pods",
  );

  loop(
    config.healthInterval,
    async () => {
      const [h, n, { attacks }] = await Promise.all([health.check(), nginx.analyze(), nginx.attacks(config.nginxLogLines)]);
      broadcast("health", h);
      broadcast("nginx", n);
      const fresh = attacks.filter((a) => Date.parse(a.time) > lastAttackTs);
      for (const a of fresh) store.saveAttack(a);
      lastAttackTs = Math.max(lastAttackTs, ...fresh.map((a) => Date.parse(a.time)));
    },
    "health",
  );

  loop(
    config.healthInterval,
    async () => {
      const res = await kube("/api/v1/pods?watch=1", undefined, 0);
      if (!res.ok) throw new Error(`Kubernetes answered ${res.status}, so pods refresh every ${config.podsInterval / 1000} s only`);
      let due: ReturnType<typeof setTimeout> | undefined;
      for await (const _ of res.body!) due ??= setTimeout(() => ((due = undefined), void podsOf(HOME)), 1000);
    },
    "pod watch",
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
