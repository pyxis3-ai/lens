import { readFile } from "fs/promises";
import { k8s } from "./k8s";
import { config } from "./config";
import { bump, topN } from "./util";
import { host } from "./host";
import type { SecuritySummary } from "../src/lib/types";

export function parseFail2ban(log: string, bannedNow = ""): SecuritySummary["fail2ban"] {
  const jails: Record<string, { banned: Set<string>; totalBanned: number; probes: number; probeIPs: Set<string> }> = {};
  const jail = (name: string) => (jails[name] ??= { banned: new Set(), totalBanned: 0, probes: 0, probeIPs: new Set() });
  for (const line of log.split("\n")) {
    const m = line.match(/\[(\S+)\]\s+(Restore Ban|Ban|Unban|Found)\s+(\S+)/);
    if (!m) continue;
    const [, name, action, ip] = m;
    const j = jail(name);
    if (action === "Found") {
      j.probes++;
      j.probeIPs.add(ip);
    } else if (action === "Unban") j.banned.delete(ip);
    else {
      j.banned.add(ip);
      if (action === "Ban") j.totalBanned++;
    }
  }
  if (bannedNow.trim()) for (const [name, ips] of Object.entries<string[]>(Object.assign({}, ...JSON.parse(bannedNow.replace(/'/g, '"'))))) jail(name).banned = new Set(ips);
  return Object.fromEntries(
    Object.entries(jails).map(([name, j]) => [
      name,
      { banned: j.banned.size, totalBanned: j.totalBanned, bannedIPs: [...j.banned], probes: j.probes, uniqueProbeIPs: j.probeIPs.size, probeIPs: [...j.probeIPs].slice(0, 50) },
    ]),
  );
}

export const security = {
  async summary() {
    const f2b = await this.fail2ban();
    const totalBanned = Object.values(f2b).reduce((s: number, j: any) => s + (j.banned || 0), 0);
    const totalProbes = Object.values(f2b).reduce((s: number, j: any) => s + (j.probes || 0), 0);
    return { fail2ban: f2b, totalBanned, totalProbes };
  },

  async fail2ban() {
    let log = "";
    try {
      log = await readFile(config.f2bLog, "utf-8");
    } catch (e) {
      console.error("[security] Failed to read fail2ban log:", (e as Error).message);
    }
    return parseFail2ban(log, config.hostAccess ? await host(["fail2ban-client", "banned"]) : "");
  },

  async sshAttacks() {
    try {
      const content = await readFile(config.authLog, "utf-8");
      const lines = content.split("\n").slice(-3000);

      const attacks: { time: string; ip: string; user: string; type: string }[] = [];
      const ipCounts: Record<string, number> = {};
      const userCounts: Record<string, number> = {};

      for (const line of lines) {
        let m = line.match(/^(\S+)\s.*Invalid user (\S+) from (\S+)/);
        if (m) {
          attacks.push({ time: m[1], ip: m[3], user: m[2], type: "invalid-user" });
          bump(ipCounts, m[3]);
          bump(userCounts, m[2]);
          continue;
        }
        m = line.match(/^(\S+)\s.*Failed password for (?:invalid user )?(\S+) from (\S+)/);
        if (m) {
          attacks.push({ time: m[1], ip: m[3], user: m[2], type: "failed-password" });
          bump(ipCounts, m[3]);
          bump(userCounts, m[2]);
          continue;
        }
        m = line.match(/^(\S+)\s.*Disconnected from authenticating user (\S+) (\S+)/);
        if (m) {
          attacks.push({ time: m[1], ip: m[3], user: m[2], type: "disconnect-probe" });
          bump(ipCounts, m[3]);
        }
      }

      const topIPs = topN(ipCounts, 10);
      const topUsers = topN(userCounts, 10);

      const invalidUsers = attacks.filter((a) => a.type === "invalid-user").length;
      const failedPasswords = attacks.filter((a) => a.type === "failed-password").length;
      const probes = attacks.filter((a) => a.type === "disconnect-probe").length;

      return {
        total: attacks.length,
        invalidUsers,
        failedPasswords,
        probes,
        recent: attacks
          .filter((a) => a.type !== "disconnect-probe")
          .slice(-50)
          .reverse(),
        topIPs,
        topUsers,
      };
    } catch (e) {
      console.error("[security] Failed to read SSH log:", (e as Error).message);
      return { total: 0, recent: [], topIPs: [], topUsers: [] };
    }
  },
};
