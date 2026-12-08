import { Database } from "bun:sqlite";
import { config } from "./config";
import type { History, Steal } from "../src/lib/types";

const db = new Database(config.dbPath, { create: true });
db.exec(`
  PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS attacks (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, ip TEXT, uri TEXT);
  CREATE TABLE IF NOT EXISTS alert_thresholds (id TEXT PRIMARY KEY, warn REAL NOT NULL, crit REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS steal (ts INTEGER NOT NULL, percent REAL NOT NULL, longest REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS metrics (ts INTEGER NOT NULL, cpu REAL NOT NULL, memory REAL NOT NULL, disk REAL NOT NULL, load REAL NOT NULL, rx REAL NOT NULL, tx REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS edits (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, path TEXT NOT NULL, object TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS notified (id TEXT PRIMARY KEY, message TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS restart_baselines (container TEXT PRIMARY KEY, count INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_attacks_ts ON attacks(ts);
  CREATE INDEX IF NOT EXISTS idx_steal_ts ON steal(ts);
  CREATE INDEX IF NOT EXISTS idx_metrics_ts ON metrics(ts);
  CREATE INDEX IF NOT EXISTS idx_edits_path ON edits(path);
`);

const nowSec = () => Math.floor(Date.now() / 1000);
const insert = (table: string, row: Record<string, string | number>) => db.run(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).fill("?")})`, Object.values(row));

setInterval(() => {
  for (const table of ["attacks", "steal", "metrics", "edits"]) db.run(`DELETE FROM ${table} WHERE ts < ?`, [nowSec() - config.retentionDays * 86400]);
}, config.cleanupInterval);

function history(table: string, columns: string, hours: number): History {
  const bucket = Math.max(60, Math.round((hours * 3600) / 144));
  const points = db.query(`SELECT (ts / ?1) * ?1 AS ts, ${columns} FROM ${table} WHERE ts > ?2 GROUP BY ts / ?1 ORDER BY ts`).all(bucket, nowSec() - hours * 3600) as History["points"];
  return { hours, bucket, points };
}

export const store = {
  saveAttack: (a: { ip: string; uri: string }) => insert("attacks", { ts: nowSec(), ip: a.ip, uri: a.uri }),
  saveSteal: (percent: number, longest: number) => insert("steal", { ts: nowSec(), percent, longest }),

  stealSince(ms: number): Steal | null {
    const r = db.query("SELECT ROUND(AVG(percent), 1) AS percent, ROUND(MAX(longest), 1) AS longestMs, COUNT(*) AS samples FROM steal WHERE ts > ?").get(Math.floor(ms / 1000)) as Steal;
    return r.samples ? r : null;
  },

  stealHistory: (hours: number) => history("steal", "ROUND(AVG(percent), 1) AS percent, ROUND(MAX(longest), 1) AS longestMs", hours),

  saveMetrics: (m: { cpu: number; memory: number; disk: number; load: number; rx: number; tx: number }) => insert("metrics", { ts: nowSec(), ...m }),

  metricsHistory: (hours: number) =>
    history("metrics", "ROUND(AVG(cpu), 1) AS cpu, ROUND(AVG(memory), 1) AS memory, ROUND(AVG(disk), 1) AS disk, ROUND(AVG(load), 2) AS load, ROUND(AVG(rx)) AS rx, ROUND(AVG(tx)) AS tx", hours),

  markNotified: (id: string, message: string) => db.run("INSERT OR IGNORE INTO notified (id, message) VALUES (?, ?)", [id, message]).changes > 0,

  clearNotified: (id: string) => (db.query("DELETE FROM notified WHERE id = ? RETURNING message").get(id) as { message: string } | null)?.message,

  restartBaselines: () => new Map((db.query("SELECT container, count FROM restart_baselines").all() as { container: string; count: number }[]).map((r) => [r.container, r.count])),

  resetRestarts: db.transaction((cluster: string, counts: [string, number][]) => {
    db.run("DELETE FROM restart_baselines WHERE container LIKE ?", [`${cluster}/%`]);
    for (const row of counts) db.run("INSERT INTO restart_baselines (container, count) VALUES (?, ?)", row);
  }),

  saveEdit: (path: string, object: string) => insert("edits", { ts: nowSec(), path, object }),

  edits: (path: string) => db.query("SELECT id, ts FROM edits WHERE path = ? ORDER BY id DESC LIMIT 20").all(path) as { id: number; ts: number }[],

  edit: (id: number) => db.query("SELECT path, object FROM edits WHERE id = ?").get(id) as { path: string; object: string } | null,

  getThresholds: () => Object.fromEntries((db.query("SELECT id, warn, crit FROM alert_thresholds").all() as { id: string; warn: number; crit: number }[]).map(({ id, ...levels }) => [id, levels])),

  saveThreshold: (id: string, warn: number, crit: number) => db.run("INSERT OR REPLACE INTO alert_thresholds (id, warn, crit) VALUES (?, ?, ?)", [id, warn, crit]),

  getAttackStats() {
    const since = (seconds: number) => (db.query("SELECT COUNT(*) as c FROM attacks WHERE ts > ?").get(nowSec() - seconds) as { c: number }).c;
    const top = (column: string) => db.query(`SELECT ${column}, COUNT(*) as c FROM attacks WHERE ts > ? GROUP BY ${column} ORDER BY c DESC LIMIT 10`).all(nowSec() - 86400);
    return { last1h: since(3600), last24h: since(86400), topIPs: top("ip"), topPaths: top("uri") };
  },
};
