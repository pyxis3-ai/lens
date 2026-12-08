import { k8s } from "./k8s";
import { config } from "./config";
import { memo } from "./cache";
import { bump, topN } from "./util";
import type { NginxStats, NginxAttack } from "../src/lib/types";

const fetchLog = memo(config.nginxCacheTTL, async () => {
  const pods = await k8s.podsByLabel(config.nginxNamespace, config.nginxLabel);
  if (!pods.length) return { records: [] as any[], wafBlocks: 0, blocks: parseBlocks([]) };
  const raw = (await Promise.all(pods.map((pod) => k8s.podLogs(config.nginxNamespace, pod, { tail: config.nginxLogLines })))).flat();
  const records: any[] = [];
  for (const line of raw) {
    if (!line.includes('"status":')) continue;
    try {
      const j = JSON.parse(line);
      if (typeof j.status === "number") records.push(j);
    } catch {}
  }
  const wafBlocks = raw.filter((l) => l.includes("ModSecurity") && l.includes("Access denied")).length;
  return { records, wafBlocks, blocks: parseBlocks(raw) };
});

const STOPPED = [429, 444];

function parseBlocks(lines: string[]) {
  const blocks = new Map<string, NonNullable<NginxAttack["rules"]>>();
  for (const line of lines) {
    if (!line.startsWith('{"transaction":')) continue;
    const t = JSON.parse(line).transaction;
    blocks.set(
      `${t.client_ip}|${Date.parse(`${t.time_stamp} UTC`) / 1000}`,
      t.messages.map((m: any) => ({ id: m.details.ruleId, message: m.message, data: m.details.data })),
    );
  }
  return blocks;
}

function aggregate(records: any[], wafBlocks: number): NginxStats {
  const byStatus: Record<string, number> = {};
  const byHost: Record<string, number> = {};
  const ipMap: Record<string, number> = {};
  const pathMap: Record<string, number> = {};
  const uaMap: Record<string, number> = {};
  const tlsVersions: Record<string, number> = {};
  let totalBytes = 0,
    totalRT = 0,
    rtCount = 0,
    totalUpstreamRT = 0,
    upstreamCount = 0;

  for (const j of records) {
    bump(byStatus, String(j.status));
    if (j.host) bump(byHost, j.host);
    if (j.remote) bump(ipMap, j.remote);
    if (j.uri) bump(pathMap, j.uri);
    if (j.ua && j.ua !== "-") bump(uaMap, j.ua);
    if (j.ssl && j.ssl !== "-") bump(tlsVersions, j.ssl);
    if (j.bytes) totalBytes += parseInt(j.bytes) || 0;
    const rt = parseFloat(j.rt);
    if (!isNaN(rt)) {
      totalRT += rt;
      rtCount++;
    }
    if (j.upstream_rt && j.upstream_rt !== "-") {
      const urt = parseFloat(j.upstream_rt);
      if (!isNaN(urt)) {
        totalUpstreamRT += urt;
        upstreamCount++;
      }
    }
  }

  return {
    requestsTotal: records.length,
    totalBytes,
    byStatus,
    byHost,
    topIPs: topN(ipMap, 20).map(([ip, count]) => ({ ip, count })),
    topPaths: topN(pathMap, 15).map(([uri, count]) => ({ uri, count })),
    topUAs: topN(uaMap, 10).map(([ua, count]) => ({ ua, count })),
    avgResponseTime: rtCount ? Math.round((totalRT / rtCount) * 1000) : 0,
    avgUpstreamTime: upstreamCount ? Math.round((totalUpstreamRT / upstreamCount) * 1000) : 0,
    wafBlocks,
    tlsVersions,
  };
}

export const nginx = {
  async analyze(): Promise<NginxStats> {
    const { records, wafBlocks } = await fetchLog();
    return aggregate(records, wafBlocks);
  },

  async attacks(limit = 100): Promise<{ attacks: NginxAttack[]; attackCount: number }> {
    const { records, blocks } = await fetchLog();
    const rules = (j: any) => {
      const second = Math.floor(Date.parse(j.time) / 1000);
      return [second, second - 1, second + 1].map((s) => blocks.get(`${j.remote}|${s}`)).find(Boolean);
    };
    const attacks = records
      .map((j) => ({ time: j.time, ip: j.remote, method: j.method, uri: j.uri, status: j.status, host: j.host, ua: j.ua, rules: rules(j) }))
      .filter((a) => a.rules || STOPPED.includes(a.status))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      .slice(-limit);
    return { attacks, attackCount: attacks.length };
  },
};
