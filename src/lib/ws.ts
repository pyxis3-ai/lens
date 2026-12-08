import { computed, reactive, ref, type Ref } from "vue";
import { act, load } from "./ui";
import type { SystemMetrics, Pod, SecuritySummary, ServiceHealth, NginxStats, Alert, NginxAttack, K8sEvent, Certificate, Node, AlertThresholds, LLMEndpoint, DiskReport, Geo, Machine } from "./types";

export const system = ref<SystemMetrics | null>(null);
export const pods = ref<Pod[]>([]);
export const security = ref<SecuritySummary | null>(null);
export const services = ref<ServiceHealth[]>([]);
export const nginxStats = ref<NginxStats | null>(null);
export const activeAlerts = ref<Alert[]>([]);
export const connected = ref(false);

export const attacks = ref<NginxAttack[]>([]);
export const attackStats = ref<{ last1h: number; last24h: number; topIPs: { ip: string; c: number }[]; topPaths: { uri: string; c: number }[] } | null>(null);
export const events = ref<K8sEvent[]>([]);
export const certificates = ref<Certificate[]>([]);
export const deployments = ref<any[]>([]);
export const statefulsets = ref<any[]>([]);
export const pvcs = ref<any[]>([]);
export const ingresses = ref<any[]>([]);
export const k8sServices = ref<any[]>([]);
export const daemonsets = ref<any[]>([]);
export const replicasets = ref<any[]>([]);
export const cronjobs = ref<any[]>([]);
export const jobs = ref<any[]>([]);
export const configmaps = ref<any[]>([]);
export const secrets = ref<any[]>([]);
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
export function shown<T extends { namespace: string; name: string }>(items: T[]): T[] {
  const q = searchFilter.value.trim().toLowerCase();
  return items.filter((i) => (!namespaceFilter.value || i.namespace === namespaceFilter.value) && (!q || i.name.includes(q) || i.namespace.includes(q)));
}
export const nodes = ref<Node[]>([]);
export const alertThresholds = ref<AlertThresholds>({});
export const llmEndpoints = ref<LLMEndpoint[]>([]);
export const llmLoading = ref(false);

let ws: WebSocket | null = null;

export function connect() {
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/ws`);
  ws.onopen = () => {
    connected.value = true;
  };
  ws.onclose = () => {
    connected.value = false;
    setTimeout(connect, 2000);
  };
  ws.onerror = () => ws?.close();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === "system") system.value = msg.data;
    if (msg.type === "pods") pods.value = msg.data;
    if (msg.type === "security") security.value = msg.data;
    if (msg.type === "health") services.value = msg.data;
    if (msg.type === "nginx") nginxStats.value = msg.data;
    if (msg.type === "alerts") activeAlerts.value = msg.data;
  };
}

async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, init).catch(() => {
    throw new Error("Lens is unreachable");
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok === false) throw new Error(body?.error || (res.ok ? "refused" : `Lens answered ${res.status}`));
  return body;
}
export const getJson = (url: string) => request(url);
export const postJson = (url: string, body: unknown) => request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const loadInto = (target: Ref<any>, url: string, what: string) => load(what, async () => (target.value = await getJson(url)));

export const loadSSH = () => loadInto(sshAttacks, "/api/security/ssh", "SSH sign-ins");
export const loadThresholds = () => loadInto(alertThresholds, "/api/alerts/thresholds", "alert thresholds");
export const loadDisk = () => loadInto(diskReport, "/api/disk", "disk");
export const loadMachine = () => loadInto(machine, "/api/machine", "machine");

export const loadAttacks = () =>
  load("attacks", async () => {
    const [aRes, sRes] = await Promise.all([getJson("/api/security/nginx?lines=100"), getJson("/api/security/stats")]);
    attacks.value = aRes.attacks || [];
    attackStats.value = sRes;
  });

export const loadEvents = () =>
  load("events and certificates", async () => {
    [events.value, certificates.value] = await Promise.all([getJson("/api/events?limit=200"), getJson("/api/certificates")]);
  });

const RESOURCE_SOURCES: [Ref<any[]>, string][] = [
  [deployments, "deployments"],
  [statefulsets, "statefulsets"],
  [pvcs, "pvcs"],
  [ingresses, "ingresses"],
  [nodes, "nodes"],
  [k8sServices, "services"],
  [daemonsets, "daemonsets"],
  [replicasets, "replicasets"],
  [cronjobs, "cronjobs"],
  [jobs, "jobs"],
  [configmaps, "configmaps"],
  [secrets, "secrets"],
];
export const RESOURCE_NAMES = RESOURCE_SOURCES.map(([, name]) => name);

export function loadResources() {
  return Promise.all(RESOURCE_SOURCES.map(([target, name]) => loadInto(target, `/api/${name}`, name)));
}

export async function loadLLM(force = false) {
  llmLoading.value = true;
  await loadInto(llmEndpoints, force ? "/api/llm?force=1" : "/api/llm", "model endpoints");
  llmLoading.value = false;
}

export const ackAlert = (id: string) => act("Acknowledging the alert", () => postJson("/api/alerts/ack", { id }), true);
export const dismissAlert = (id: string) => act("Dismissing the alert", () => postJson("/api/alerts/dismiss", { id }), true);
export const saveThreshold = (id: string, warn: number, crit: number) =>
  act(
    `Saving the ${id} thresholds`,
    async () => {
      await postJson("/api/alerts/thresholds", { id, warn, crit });
      await loadThresholds();
    },
    true,
  );
