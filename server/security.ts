import { readFile } from "fs/promises";
import { k8s } from "./k8s";
import { config } from "./config";
import { bump, topN } from "./util";
import { isIP } from "net";
import { memo } from "./cache";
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

const PRIVATE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe[89ab])/i;
export const bannable = (ip: string, caller: string) => isIP(ip) !== 0 && ip !== caller && !PRIVATE.test(ip);

export const parseBans = (listing: string) => [...listing.matchAll(/^(\S+)\s.*= (.+)$/gm)].map(([, ip, until]) => ({ ip, until }));

export function parseAuthLog(log: string) {
  const attacks: { time: string; ip: string; user: string; type: string }[] = [];
  const ipCounts: Record<string, number> = {};
  const userCounts: Record<string, number> = {};
  const signIns = new Map<string, { ip: string; user: string; method: string; key: string; count: number; last: string }>();
  for (const line of log.split("\n")) {
    const accepted = line.match(/^(\S+)\s.*Accepted (\S+) for (\S+) from (\S+) port \d+ ssh2(?:: (.+))?/);
    if (accepted) {
      const [, last, method, user, ip, key = ""] = accepted;
      const id = `${ip} ${user} ${key}`;
      const count = (signIns.get(id)?.count ?? 0) + 1;
      signIns.delete(id);
      signIns.set(id, { ip, user, method, key, count, last });
      continue;
    }
    const m =
      line.match(/^(\S+)\s.*(Invalid user) (\S+) from (\S+)/) ??
      line.match(/^(\S+)\s.*(Failed password) for (?:invalid user )?(\S+) from (\S+)/) ??
      line.match(/^(\S+)\s.*(Disconnected from authenticating user) (\S+) (\S+)/);
    if (!m) continue;
    const type = { "Invalid user": "invalid-user", "Failed password": "failed-password", "Disconnected from authenticating user": "disconnect-probe" }[m[2]]!;
    attacks.push({ time: m[1], ip: m[4], user: m[3], type });
    bump(ipCounts, m[4]);
    if (type !== "disconnect-probe") bump(userCounts, m[3]);
  }
  const count = (type: string) => attacks.filter((a) => a.type === type).length;
  return {
    total: attacks.length,
    invalidUsers: count("invalid-user"),
    failedPasswords: count("failed-password"),
    probes: count("disconnect-probe"),
    recent: attacks
      .filter((a) => a.type !== "disconnect-probe")
      .slice(-50)
      .reverse(),
    topIPs: topN(ipCounts, 10),
    topUsers: topN(userCounts, 10),
    signIns: [...signIns.values()].reverse(),
  };
}

const refused = (ok: boolean) => ({ ok, error: ok ? undefined : "fail2ban refused" });

export const security = {
  async summary() {
    const f2b = await this.fail2ban();
    const totalBanned = Object.values(f2b).reduce((s: number, j: any) => s + (j.banned || 0), 0);
    const totalProbes = Object.values(f2b).reduce((s: number, j: any) => s + (j.probes || 0), 0);
    return { fail2ban: f2b, totalBanned, totalProbes };
  },

  fail2ban: memo(config.fail2banCacheTTL, async () => {
    let log = "";
    try {
      log = await readFile(config.f2bLog, "utf-8");
    } catch (e) {
      console.error("[security] Failed to read fail2ban log:", (e as Error).message);
    }
    return parseFail2ban(log, config.hostAccess ? await host(["fail2ban-client", "banned"]) : "");
  }),

  async sshAttacks() {
    try {
      return parseAuthLog(await readFile(config.authLog, "utf-8"));
    } catch (e) {
      console.error("[security] Failed to read SSH log:", (e as Error).message);
      return parseAuthLog("");
    }
  },

  async bans(jail: string) {
    return parseBans(await host(["fail2ban-client", "get", jail, "banip", "--with-time"]));
  },

  async ban(ip: string) {
    const ok = (await host(["fail2ban-client", "set", config.banJail, "banip", ip])).trim() === "1";
    await this.fail2ban(true);
    return refused(ok);
  },

  async unban(jail: string, ip: string) {
    const ok = (await host(["fail2ban-client", "set", jail, "unbanip", ip])).trim() === "1";
    await this.fail2ban(true);
    return refused(ok);
  },
};
