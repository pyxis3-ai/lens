export function formatBytes(bytes: number): string {
  if (!(bytes > 0)) return "0 B";
  const i = Math.min(4, Math.max(0, Math.floor(Math.log(bytes) / Math.log(1024))));
  return parseFloat((bytes / Math.pow(1024, i)).toFixed(1)) + " " + ["B", "KB", "MB", "GB", "TB"][i];
}

export const cpuMillis = (cpu: string | null) => (!cpu ? 0 : cpu.endsWith("m") ? parseFloat(cpu) : parseFloat(cpu) * 1000);

export function formatUptime(seconds: number): string {
  const [d, h, m] = [Math.floor(seconds / 86400), Math.floor((seconds % 86400) / 3600), Math.floor((seconds % 3600) / 60)];
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function timeAgo(iso: string): string {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  const h = Math.floor(m / 60);
  return h >= 24 ? `${Math.floor(h / 24)}d` : h > 0 ? `${h}h` : `${m}m`;
}

export const formatRate = (bps: number) => (bps < 1024 ? `${bps}B/s` : bps < 1048576 ? `${(bps / 1024).toFixed(1)}K/s` : `${(bps / 1048576).toFixed(1)}M/s`);

export const podSymbol = (status: string, ready: boolean) => (status === "Running" ? (ready ? "●" : "◐") : status === "Succeeded" ? "✓" : status === "Pending" ? "◌" : "✕");
export const podColor = (status: string, ready: boolean) => (status === "Running" ? (ready ? "text-emerald-400" : "text-amber-400") : status === "Succeeded" ? "text-zinc-500" : "text-red-400");

export const httpStatusColor = (status: number) =>
  status === 403 || status === 444 ? "text-red-400" : status === 404 ? "text-amber-400" : status === 429 ? "text-orange-400" : status >= 500 ? "text-red-500" : "text-zinc-500";
export const httpStatusCategoryColor = (status: string) => ({ 1: "text-zinc-400", 2: "text-emerald-400", 3: "text-blue-400", 4: "text-amber-400" })[status[0]] ?? "text-red-400";

export const barColor = (pct: number, warn = 70, crit = 85) => (pct > crit ? "bg-red-500" : pct > warn ? "bg-amber-500" : "bg-emerald-500");
export const metricColor = (pct: number, warn = 70, crit = 85) => (pct > crit ? "text-red-400" : pct > warn ? "text-amber-400" : "text-emerald-400");

export const logLineColor = (line: string) =>
  /error|fatal|panic/i.test(line) ? "text-red-400" : /warn/i.test(line) ? "text-amber-400" : /debug/i.test(line) && !/info/i.test(line) ? "text-zinc-600" : "text-zinc-400";

export const daysUntil = (date: string) => Math.floor((new Date(date).getTime() - Date.now()) / 86400_000);
