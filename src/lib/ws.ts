import { ref, type Ref } from "vue";
import type { SystemMetrics, Pod, SecuritySummary, ServiceHealth, NginxStats, Alert, NginxAttack, K8sEvent, Certificate, Node, AlertThresholds, LLMEndpoint, StealHistory, DiskReport } from "./types";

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
} | null>(null);
export const namespaceFilter = ref<string>("");
export const searchFilter = ref("");
export const panelTab = ref<"alerts" | "health" | "node" | "security" | "events" | "terminal" | "disk" | "steal" | null>(null);
export const diskReport = ref<DiskReport | null>(null);
export function shown<T extends { namespace: string; name: string }>(items: T[]): T[] {
  const q = searchFilter.value.trim().toLowerCase();
  return items.filter((i) => (!namespaceFilter.value || i.namespace === namespaceFilter.value) && (!q || i.name.includes(q) || i.namespace.includes(q)));
}
export const nodes = ref<Node[]>([]);
export const alertThresholds = ref<AlertThresholds>({});
export const stealHistory = ref<StealHistory | null>(null);
export const llmEndpoints = ref<LLMEndpoint[]>([]);
export const llmLoading = ref(false);
export const llmError = ref<string | null>(null);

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

async function fetchJson(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

export function postJson(url: string, body: unknown) {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function load(target: Ref<any>, url: string) {
  try {
    target.value = await fetchJson(url);
  } catch (e) {
    console.error(`[ws] ${url} failed:`, e);
  }
}

export const loadSSH = () => load(sshAttacks, "/api/security/ssh");
export const loadThresholds = () => load(alertThresholds, "/api/alerts/thresholds");
export const loadDisk = () => load(diskReport, "/api/disk");
export const loadSteal = (hours: number) => load(stealHistory, `/api/steal?hours=${hours}`);

export async function loadAttacks() {
  try {
    const [aRes, sRes] = await Promise.all([fetchJson("/api/security/nginx?lines=100"), fetchJson("/api/security/stats")]);
    attacks.value = aRes.attacks || [];
    attackStats.value = sRes;
  } catch (e) {
    console.error("[ws] loadAttacks failed:", e);
  }
}

export async function loadEvents() {
  try {
    const [ev, cert] = await Promise.all([fetchJson("/api/events?limit=200"), fetchJson("/api/certificates")]);
    events.value = ev;
    certificates.value = cert;
  } catch (e) {
    console.error("[ws] loadEvents failed:", e);
  }
}

const RESOURCE_SOURCES: [Ref<any[]>, string][] = [
  [deployments, "/api/deployments"],
  [statefulsets, "/api/statefulsets"],
  [pvcs, "/api/pvcs"],
  [ingresses, "/api/ingresses"],
  [nodes, "/api/nodes"],
  [k8sServices, "/api/services"],
  [daemonsets, "/api/daemonsets"],
  [replicasets, "/api/replicasets"],
  [cronjobs, "/api/cronjobs"],
  [jobs, "/api/jobs"],
  [configmaps, "/api/configmaps"],
  [secrets, "/api/secrets"],
];

export function loadResources() {
  return Promise.all(RESOURCE_SOURCES.map(([target, url]) => load(target, url)));
}

export async function loadLLM(force = false) {
  llmLoading.value = true;
  llmError.value = null;
  try {
    llmEndpoints.value = await fetchJson(force ? "/api/llm?force=1" : "/api/llm");
  } catch (e: any) {
    llmError.value = e?.message || "scan failed";
    console.error("[ws] loadLLM failed:", e);
  } finally {
    llmLoading.value = false;
  }
}

export async function ackAlert(id: string) {
  try {
    await postJson("/api/alerts/ack", { id });
  } catch (e) {
    console.error("[ws] ackAlert failed:", e);
  }
}

export async function dismissAlert(id: string) {
  try {
    await postJson("/api/alerts/dismiss", { id });
  } catch (e) {
    console.error("[ws] dismissAlert failed:", e);
  }
}

export async function saveThreshold(id: string, warn: number, crit: number) {
  try {
    await postJson("/api/alerts/thresholds", { id, warn, crit });
    await loadThresholds();
  } catch (e) {
    console.error("[ws] saveThreshold failed:", e);
  }
}
