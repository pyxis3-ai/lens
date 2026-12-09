import { readFile } from "fs/promises";
import { statfsSync } from "fs";
import { config } from "./config";
import { steal } from "./steal";
import type { SystemMetrics } from "../src/lib/types";

const readProc = (name: string) => readFile(`${config.hostProc}/${name}`, "utf-8").catch(() => "");
const tenth = (fraction: number) => Math.round(fraction * 100 * 10) / 10;

const prevCpu: Record<string, { idle: number; total: number }> = {};

function cpuPercent(line: string) {
  const [name, ...parts] = line.split(/\s+/);
  const values = parts.map(Number);
  const now = { idle: values[3] + (values[4] || 0), total: values.reduce((s, v) => s + v, 0) };
  const was = prevCpu[name] ?? { idle: 0, total: 0 };
  prevCpu[name] = now;
  return now.total === was.total ? 0 : tenth(1 - (now.idle - was.idle) / (now.total - was.total));
}

function parseNetworkBytes(dev: string): { rx: number; tx: number } {
  const net = { rx: 0, tx: 0 };
  for (const line of dev.split("\n")) {
    const match = line.match(/^\s*(\w+):\s*(\d+)(?:\s+\d+){7}\s+(\d+)/);
    if (!match || /^(lo|veth|docker|cni|flannel|kube|cali|tunl|dummy)/.test(match[1])) continue;
    net.rx += parseInt(match[2]);
    net.tx += parseInt(match[3]);
  }
  return net;
}

let prevNet: { rx: number; tx: number; ts: number } | null = null;

export const metrics = {
  async system(): Promise<SystemMetrics> {
    const [meminfo, loadavg, stat, uptime, netdev, ...sockets] = await Promise.all(["meminfo", "loadavg", "stat", "uptime", "1/net/dev", "1/net/sockstat", "1/net/sockstat6"].map(readProc));

    const mem = (k: string) => parseInt(meminfo.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1] || "0") * 1024;
    const [memTotal, memAvail, swapTotal, swapFree] = ["MemTotal", "MemAvailable", "SwapTotal", "SwapFree"].map(mem);
    const memUsed = memTotal - memAvail;
    const swapUsed = swapTotal - swapFree;

    const [percent = 0, ...perCore] = stat
      .split("\n")
      .filter((l) => /^cpu/.test(l))
      .map(cpuPercent);
    const loads = loadavg.split(" ");

    const net = parseNetworkBytes(netdev);
    const now = Date.now();
    const was = prevNet ?? { ...net, ts: now };
    const dt = (now - was.ts) / 1000;
    const rate = (bytes: number, before: number) => Math.max(0, Math.round(dt > 0 ? (bytes - before) / dt : 0));
    const rates = { rxRate: rate(net.rx, was.rx), txRate: rate(net.tx, was.tx) };
    prevNet = { ...net, ts: now };

    let disk = { total: 0, used: 0, free: 0, percent: 0 };
    try {
      const s = statfsSync("/");
      const [total, free] = [s.blocks * s.bsize, s.bfree * s.bsize];
      disk = { total, used: total - free, free, percent: total ? tenth((total - free) / total) : 0 };
    } catch {}

    return {
      cpu: { percent, cores: perCore.length, perCore, load1: parseFloat(loads[0] || "0"), load5: parseFloat(loads[1] || "0"), load15: parseFloat(loads[2] || "0"), steal: steal.current() },
      memory: { total: memTotal, used: memUsed, available: memAvail, buffers: mem("Buffers"), cached: mem("Cached"), percent: memTotal ? tenth(memUsed / memTotal) : 0 },
      swap: { total: swapTotal, used: swapUsed, percent: swapTotal ? tenth(swapUsed / swapTotal) : 0 },
      network: { rxBytes: net.rx, txBytes: net.tx, ...rates, connections: sockets.reduce((sum, s) => sum + Number(s.match(/^TCP6?: inuse (\d+)/m)?.[1] ?? 0), 0) },
      disk,
      uptime: parseFloat(uptime.split(" ")[0] || "0"),
      processes: parseInt(loads[3]?.split("/")[1] || "0"),
    };
  },
};
