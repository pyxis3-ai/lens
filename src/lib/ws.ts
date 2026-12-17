import { computed, reactive, ref, toRef, watch, type Ref } from "vue";
import { act, approve, load, notify } from "./ui";
import { exactly, matcher, type Row } from "./filter";
import { KIND_TABS, tabOf } from "./kinds";
import type { SystemMetrics, Pod, SecuritySummary, ServiceHealth, NginxStats, Alert, NginxAttack, K8sEvent, Node, AlertThresholds, LLMEndpoint, DiskReport, Finding, Geo, Machine } from "./types";

export const system = ref<SystemMetrics | null>(null);
export const pods = ref<Pod[]>([]);
export const security = ref<SecuritySummary | null>(null);
export const services = ref<ServiceHealth[]>([]);
export const nginxStats = ref<NginxStats | null>(null);
export const activeAlerts = ref<Alert[]>([]);
export const connected = ref(false);

export const attacks = ref<NginxAttack[]>([]);
export const attackStats = ref<{ last1h: number; last24h: number; topIPs: { ip: string; c: number }[]; topPaths: { uri: string; c: number }[] } | null>(null);
export const events = ref<K8sEvent[] | null>(null);
export const findings = ref<Finding[] | null>(null);
export const lists = reactive<Record<string, any[]>>({});
export const nodes = computed<Node[]>(() => lists.node ?? []);
export const clusters = ref<string[]>([]);
export const cluster = ref(localStorage.getItem("lens-cluster") || "");
export const clusterName = computed(() => cluster.value || clusters.value[0] || "");
export const activeTab = ref("pods");
export const faultsOnly = ref(false);
export const sshAttacks = ref<{
  total: number;
  invalidUsers: number;
  failedPasswords: number;
  probes: number;
  recent: { time: string; ip: string; user: string; type: string }[];
  topIPs: [string, number][];
  topUsers: [string, number][];
  signIns: { ip: string; user: string; method: string; key: string; count: number; last: string }[];
} | null>(null);
export const namespaceFilter = ref<string>("");
export const searchFilter = ref("");
export const panelTab = ref<"alerts" | "health" | "node" | "security" | "events" | "logs" | "terminal" | "disk" | "steal" | null>(null);
export const diskReport = ref<DiskReport | null>(null);
export const hostAccess = computed(() => !!diskReport.value?.available);
export const machine = ref<Machine | null>(null);
export const geo = reactive<Record<string, Geo | null>>({});
let unlocated: string[] = [];
export function locate(ip: string) {
  if (ip in geo) return;
  geo[ip] = null;
  if (!unlocated.length)
    setTimeout(() => {
      const ips = unlocated;
      unlocated = [];
      load("where addresses are from", async () => Object.assign(geo, await postJson("/api/geo", { ips })));
    });
  unlocated.push(ip);
}
function matching<T extends Row>(items: T[]): T[] {
  const match = matcher(searchFilter.value);
  return items.filter((i) => (!namespaceFilter.value || !i.namespace || i.namespace === namespaceFilter.value) && match(i));
}
export const faulty = <T extends Row>(items: T[], fault?: (row: T) => boolean): T[] => matching(items).filter((i) => !!fault?.(i));
export const shown = <T extends Row>(items: T[], fault?: (row: T) => boolean): T[] => (faultsOnly.value ? faulty(items, fault) : matching(items));
export function goTo(kind: string, namespace: string, name: string) {
  const tab = tabOf(kind);
  if (!tab) return notify(`Lens has no list of ${kind}s`);
  activeTab.value = tab;
  faultsOnly.value = false;
  namespaceFilter.value = namespace;
  searchFilter.value = exactly(name);
}
export const alertThresholds = ref<AlertThresholds>({});
export const llmEndpoints = ref<LLMEndpoint[]>([]);
export const llmLoading = ref(false);

const FEEDS: Record<string, Ref<any>> = { system, pods, security, health: services, nginx: nginxStats, alerts: activeAlerts };
let ws: WebSocket | null = null;

export function connect() {
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = (ws = new WebSocket(`${proto}//${location.host}/ws?cluster=${encodeURIComponent(cluster.value)}`));
  ws.onopen = () => (connected.value = true);
  ws.onclose = () => {
    if (ws !== socket) return;
    connected.value = false;
    setTimeout(connect, 2000);
  };
  ws.onerror = () => ws?.close();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (Object.hasOwn(FEEDS, msg.type)) FEEDS[msg.type].value = msg.data;
  };
}

async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { ...init?.headers, ...(cluster.value && { "x-lens-cluster": cluster.value }) } }).catch(() => {
    throw new Error("Lens is unreachable");
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) throw new Error(body?.error || (res.ok ? "refused" : `Lens answered ${res.status}`));
  return body;
}
export const getJson = (url: string) => request(url);
export const postJson = (url: string, body: unknown) => request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const loadInto = (target: Ref<any>, url: string, what: string) => load(what, async () => (target.value = await getJson(url)));

const loadSSH = () => loadInto(sshAttacks, "/api/security/ssh", "SSH sign-ins");
export const loadThresholds = () => loadInto(alertThresholds, "/api/alerts/thresholds", "alert thresholds");
export const loadDisk = () => loadInto(diskReport, "/api/disk", "disk");
export const loadMachine = () => loadInto(machine, "/api/machine", "machine");

const loadAttacks = () =>
  load("attacks", async () => {
    const [aRes, sRes] = await Promise.all([getJson("/api/security/nginx?lines=100"), getJson("/api/security/stats")]);
    attacks.value = aRes.attacks || [];
    attackStats.value = sRes;
  });

const whatOf = (kind: string) => KIND_TABS.find((t) => t.kind === kind)?.what ?? kind;
export const loadKind = (kind: string) => loadInto(toRef(lists, kind), `/api/list?kind=${encodeURIComponent(kind)}`, whatOf(kind));
export const LIST_NAMES = KIND_TABS.map((t) => t.what);

const loadEvents = () => loadInto(events, "/api/events", "events");

export const loadScan = () => loadInto(findings, "/api/scan", "the scan");
const loadPanel = () => panelTab.value === "security" && loadAttacks();
export const reload = () => (loadResources(), loadEvents(), loadPanel());
const loadSecurity = () => (loadPanel(), panelTab.value === "security" && loadSSH());
export const refresh = () => (reload(), loadLLM(), loadScan(), loadSecurity());
watch(panelTab, loadSecurity);

function loadResources() {
  const open = KIND_TABS.find((t) => t.tab === activeTab.value)?.kind ?? (activeTab.value.includes(".") ? activeTab.value : null);
  return Promise.all([...new Set([...KIND_TABS.filter((t) => t.eager).map((t) => t.kind), ...(open ? [open] : [])])].map(loadKind));
}

export async function setCluster(name: string) {
  cluster.value = name === clusters.value[0] ? "" : name;
  localStorage.setItem("lens-cluster", cluster.value);
  for (const kind of Object.keys(lists)) delete lists[kind];
  pods.value = [];
  ws?.close();
  connect();
  await Promise.all([loadResources(), loadEvents(), loadScan()]);
}
export const loadClusters = () =>
  load("clusters", async () => {
    clusters.value = await getJson("/api/clusters");
    if (cluster.value && !clusters.value.includes(cluster.value)) await setCluster("");
  });

const rowName = (row: Row) => (row.namespace ? `${row.namespace}/${row.name}` : row.name);
async function each<R extends Row>(question: string, doing: string, rows: R[], run: (row: R) => Promise<unknown>) {
  const names = rows.map(rowName);
  const several = names.length > 1;
  if (!names.length || !(await approve(`${question} ${several ? `these ${names.length}` : names[0]}?`, several ? names.join("\n") : ""))) return false;
  return act(`${doing} ${several ? `${names.length} objects` : names[0]}`, async () => {
    const failed: string[] = [];
    for (const row of rows) await run(row).catch((e) => failed.push(several ? `${rowName(row)}: ${e.message}` : e.message));
    if (failed.length) throw new Error(failed.join("; "));
  });
}
const post =
  (url: string, kind: string, extra: object = {}) =>
  (row: Row) =>
    postJson(url, { kind, namespace: row.namespace, name: row.name, ...extra });
const relist = async (kind: string, done: boolean) => (done && kind !== "pod" && (await loadKind(kind)), done);
export const removeAll = async (kind: string, rows: Row[]) => relist(kind, await each("Delete", "Deleting", rows, post("/api/resource/delete", kind)));
export const killAll = (rows: Row[]) => each("Kill now, without waiting for a clean stop,", "Killing", rows, post("/api/resource/delete", "pod", { now: true }));
export const restartOwners = (question: string, owners: (Row & { kind: string })[]) =>
  each(question, "Restarting", owners, (owner) => postJson("/api/workload/restart", { kind: owner.kind, namespace: owner.namespace, name: owner.name }));
export const restartAll = (kind: string, rows: Row[]) =>
  restartOwners(
    "Restart",
    rows.map((row) => ({ ...row, kind })),
  );
export const actOn = async (question: string, doing: string, url: string, kind: string, row: Row, extra: object = {}) => relist(kind, await each(question, doing, [row], post(url, kind, extra)));

export async function loadLLM(force = false) {
  llmLoading.value = true;
  await loadInto(llmEndpoints, force ? "/api/llm?force=1" : "/api/llm", "model endpoints");
  llmLoading.value = false;
}

export const dismissAlert = (id: string, dismissed: boolean) => act(dismissed ? "Dismissing the alert" : "Bringing the alert back", () => postJson("/api/alerts/dismiss", { id, dismissed }), true);
export const saveThreshold = (id: string, warn: number, crit: number) =>
  act(
    `Saving the ${id} thresholds`,
    async () => {
      await postJson("/api/alerts/thresholds", { id, warn, crit });
      await loadThresholds();
    },
    true,
  );
