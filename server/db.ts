import { Database } from "bun:sqlite";
import { config } from "./config";
import type { History, Steal } from "../src/lib/types";

interface ThresholdRow {
  id: string;
  warn: number;
  crit: number;
}
interface CountRow {
  c: number;
}

const db = new Database(config.dbPath, { create: true });
db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");

db.exec(`
  CREATE TABLE IF NOT EXISTS attacks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL, ip TEXT, uri TEXT
  );
  CREATE TABLE IF NOT EXISTS alert_thresholds (
    id TEXT PRIMARY KEY,
    warn REAL NOT NULL,
    crit REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_attacks_ts ON attacks(ts);
  CREATE TABLE IF NOT EXISTS steal (
    ts INTEGER NOT NULL,
    percent REAL NOT NULL,
    longest REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_steal_ts ON steal(ts);
  CREATE TABLE IF NOT EXISTS metrics (
    ts INTEGER NOT NULL,
    cpu REAL NOT NULL,
    memory REAL NOT NULL,
    disk REAL NOT NULL,
    load REAL NOT NULL,
    rx REAL NOT NULL,
    tx REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_metrics_ts ON metrics(ts);
  CREATE TABLE IF NOT EXISTS edits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    path TEXT NOT NULL,
    object TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_edits_path ON edits(path);
  CREATE TABLE IF NOT EXISTS notified (
    id TEXT PRIMARY KEY,
    message TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS restart_baselines (
    container TEXT PRIMARY KEY,
    count INTEGER NOT NULL
  );
`);

const nowSec = () => Math.floor(Date.now() / 1000);

setInterval(() => {
  const cutoff = nowSec() - config.retentionDays * 86400;
  db.run("DELETE FROM attacks WHERE ts < ?", [cutoff]);
  db.run("DELETE FROM steal WHERE ts < ?", [cutoff]);
  db.run("DELETE FROM metrics WHERE ts < ?", [cutoff]);
  db.run("DELETE FROM edits WHERE ts < ?", [cutoff]);
}, config.cleanupInterval);

function history(table: string, columns: string, hours: number): History {
  const bucket = Math.max(60, Math.round((hours * 3600) / 144));
  const points = db.query(`SELECT (ts / ?1) * ?1 AS ts, ${columns} FROM ${table} WHERE ts > ?2 GROUP BY ts / ?1 ORDER BY ts`).all(bucket, nowSec() - hours * 3600) as History["points"];
  return { hours, bucket, points };
}

export const store = {
  saveAttack(a: { ip: string; uri: string }) {
    db.run("INSERT INTO attacks (ts, ip, uri) VALUES (?, ?, ?)", [nowSec(), a.ip, a.uri]);
  },

  saveSteal(percent: number, longestMs: number) {
    db.run("INSERT INTO steal (ts, percent, longest) VALUES (?, ?, ?)", [nowSec(), percent, longestMs]);
  },

  stealSince(ms: number): Steal | null {
    const r = db.query("SELECT ROUND(AVG(percent), 1) AS percent, ROUND(MAX(longest), 1) AS longestMs, COUNT(*) AS samples FROM steal WHERE ts > ?").get(Math.floor(ms / 1000)) as Steal;
    return r.samples ? r : null;
  },

  stealHistory: (hours: number) => history("steal", "ROUND(AVG(percent), 1) AS percent, ROUND(MAX(longest), 1) AS longestMs", hours),

  saveMetrics(m: { cpu: number; memory: number; disk: number; load: number; rx: number; tx: number }) {
    db.run("INSERT INTO metrics (ts, cpu, memory, disk, load, rx, tx) VALUES (?, ?, ?, ?, ?, ?, ?)", [nowSec(), m.cpu, m.memory, m.disk, m.load, m.rx, m.tx]);
  },

  metricsHistory: (hours: number) =>
    history("metrics", "ROUND(AVG(cpu), 1) AS cpu, ROUND(AVG(memory), 1) AS memory, ROUND(AVG(disk), 1) AS disk, ROUND(AVG(load), 2) AS load, ROUND(AVG(rx)) AS rx, ROUND(AVG(tx)) AS tx", hours),

  markNotified: (id: string, message: string) => db.run("INSERT OR IGNORE INTO notified (id, message) VALUES (?, ?)", [id, message]).changes > 0,

  clearNotified: (id: string) => (db.query("DELETE FROM notified WHERE id = ? RETURNING message").get(id) as { message: string } | null)?.message,

  restartBaselines: () => new Map((db.query("SELECT container, count FROM restart_baselines").all() as { container: string; count: number }[]).map((r) => [r.container, r.count])),

  resetRestarts: db.transaction((cluster: string, counts: [string, number][]) => {
    db.run("DELETE FROM restart_baselines WHERE container LIKE ?", [`${cluster}/%`]);
    for (const row of counts) db.run("INSERT INTO restart_baselines (container, count) VALUES (?, ?)", row);
  }),

  saveEdit(path: string, object: string) {
    db.run("INSERT INTO edits (ts, path, object) VALUES (?, ?, ?)", [nowSec(), path, object]);
  },

  edits: (path: string) => db.query("SELECT id, ts FROM edits WHERE path = ? ORDER BY id DESC LIMIT 20").all(path) as { id: number; ts: number }[],

  edit: (id: number) => db.query("SELECT path, object FROM edits WHERE id = ?").get(id) as { path: string; object: string } | null,

  getThresholds(): Record<string, { warn: number; crit: number }> {
    const rows = db.query("SELECT id, warn, crit FROM alert_thresholds").all() as ThresholdRow[];
    const result: Record<string, { warn: number; crit: number }> = {};
    for (const r of rows) result[r.id] = { warn: r.warn, crit: r.crit };
    return result;
  },

  saveThreshold(id: string, warn: number, crit: number) {
    db.run("INSERT OR REPLACE INTO alert_thresholds (id, warn, crit) VALUES (?, ?, ?)", [id, warn, crit]);
  },

  getAttackStats() {
    const now = nowSec();
    return {
      last1h: (db.query("SELECT COUNT(*) as c FROM attacks WHERE ts > ?").get(now - 3600) as CountRow | null)?.c || 0,
      last24h: (db.query("SELECT COUNT(*) as c FROM attacks WHERE ts > ?").get(now - 86400) as CountRow | null)?.c || 0,
      topIPs: db.query("SELECT ip, COUNT(*) as c FROM attacks WHERE ts > ? GROUP BY ip ORDER BY c DESC LIMIT 10").all(now - 86400),
      topPaths: db.query("SELECT uri, COUNT(*) as c FROM attacks WHERE ts > ? GROUP BY uri ORDER BY c DESC LIMIT 10").all(now - 86400),
    };
  },
};
