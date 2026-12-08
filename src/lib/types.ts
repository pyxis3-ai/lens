export interface Steal {
  percent: number;
  longestMs: number;
  samples: number;
}
export interface History {
  hours: number;
  bucket: number;
  points: ({ ts: number } & Record<string, number>)[];
}
export interface Geo {
  country: string;
  place: string;
  network: string;
}
export interface Machine {
  updates: number | null;
  rebootRequired: boolean;
  rebootPackages: string[];
  banJail: string;
}

export interface DiskReport {
  available: boolean;
  scanning: boolean;
  scannedAt: number;
  volumes: { namespace: string; claim: string; path: string; capacity: number; bytes: number | null }[];
  folders: { path: string; bytes: number; own?: boolean }[];
  images: { digest: string; names: string[]; refs: string[]; bytes: number; used: boolean }[];
  backups: { cronJob: string; schedule: string | null; suspended: boolean; lastRun: string | null; lastSuccess: string | null; snapshots: number; newest: string | null; bytes: number | null } | null;
  error?: string;
}

export interface SystemMetrics {
  cpu: { percent: number; cores: number; perCore: number[]; load1: number; load5: number; load15: number; steal: Steal | null };
  memory: { total: number; used: number; available: number; percent: number; buffers: number; cached: number };
  swap: { total: number; used: number; percent: number };
  disk: { total: number; used: number; free: number; percent: number };
  network: { rxBytes: number; txBytes: number; rxRate: number; txRate: number; connections: number };
  uptime: number;
  processes: number;
}

interface ContainerInfo {
  name: string;
  ready: boolean;
  restarts: number;
  state: string;
  cpu: number | null;
  memory: number | null;
  requests: { cpu: string | null; memory: number | null };
  limits: { cpu: string | null; memory: number | null };
  image: string;
}

export interface Pod {
  namespace: string;
  name: string;
  labels: Record<string, string>;
  ports: number[];
  status: string;
  ready: boolean;
  readyCount: number;
  totalCount: number;
  restarts: number;
  containers: ContainerInfo[];
  age: string;
  node: string;
  ip: string;
  qos: string;
  cpu: string | null;
  memory: number | null;
  metricsAvailable: boolean;
  lastTermination: { reason: string; exitCode: number; time: string } | null;
  ownerKind: string;
  ownerName: string;
}

export interface Node {
  namespace: string;
  name: string;
  status: string;
  unschedulable: boolean;
  roles: string[];
  cpu: number | null;
  memory: number | null;
  allocatable: { cpu: number; memory: number; pods: number };
  capacity: { cpu: number; memory: number };
  age: string;
  version: string;
  os: string;
  arch: string;
  containerRuntime: string;
  conditions: string[];
}

interface Fail2banJail {
  banned: number;
  totalBanned: number;
  bannedIPs: string[];
  probes: number;
  uniqueProbeIPs: number;
  probeIPs: string[];
}
export interface SecuritySummary {
  fail2ban: Record<string, Fail2banJail>;
  totalBanned: number;
  totalProbes: number;
}
export interface NginxAttack {
  time: string;
  ip: string;
  method: string;
  uri: string;
  status: number;
  host: string;
  ua: string;
  rules?: { id: string; message: string; data: string }[];
}
export interface ServiceHealth {
  name: string;
  host: string;
  namespace: string;
  status: number;
  ok: boolean;
  latency: number;
  error?: string;
}
export interface K8sEvent {
  namespace: string;
  type: string;
  reason: string;
  message: string;
  object: string;
  time: string;
  count: number;
}
export interface Certificate {
  name: string;
  namespace: string;
  age: string;
  ready: boolean;
  notAfter: string;
  renewalTime: string;
  dnsNames: string[];
}
export interface Alert {
  id: string;
  level: "warning" | "critical";
  message: string;
  ts: number;
  resolved: boolean;
  acknowledged: boolean;
}

export interface NginxStats {
  requestsTotal: number;
  totalBytes: number;
  byStatus: Record<string, number>;
  byHost: Record<string, number>;
  topIPs: { ip: string; count: number }[];
  topPaths: { uri: string; count: number }[];
  topUAs: { ua: string; count: number }[];
  avgResponseTime: number;
  avgUpstreamTime: number;
  wafBlocks: number;
  tlsVersions: Record<string, number>;
}

export interface AlertThresholds {
  [key: string]: { warn: number; crit: number };
}

export type ResourceCol = { h: string; r?: boolean; cls?: string | ((row: any) => string); val: (row: any) => any; sort?: (row: any) => any };

export interface LLMEndpoint {
  namespace: string;
  service: string;
  port: number;
  url: string;
  status: "ok" | "partial" | "down";
  models: string[];
  latencyMs: number;
  runtime: string;
  servedBy?: string;
  error?: string;
}
