<script setup lang="ts">
import { computed } from "vue";
import { machine, nodes, pods, system } from "../lib/ws";
import HistoryPanel from "./HistoryPanel.vue";
import Failed from "./Failed.vue";
import { barColor, cpuMillis, formatBytes, formatRate, formatUptime, timeAgo } from "../lib/formatters";

const percent = (n: number) => `${n}%`;
const HISTORY = [
  { key: "cpu", label: "CPU", format: percent },
  { key: "memory", label: "memory", format: percent },
  { key: "load", label: "load", format: String },
  { key: "disk", label: "disk", format: percent },
  { key: "rx", label: "network in", format: formatRate },
  { key: "tx", label: "network out", format: formatRate },
];

const facts = computed(() => {
  const s = system.value;
  if (!s) return [];
  return [
    {
      title: `MEMORY ${s.memory.percent}%`,
      rows: [
        ["used", formatBytes(s.memory.used)],
        ["available", formatBytes(s.memory.available)],
        ["cached", formatBytes(s.memory.cached)],
        ["buffers", formatBytes(s.memory.buffers)],
        ["total", formatBytes(s.memory.total)],
        ["swap used", `${formatBytes(s.swap.used)} of ${formatBytes(s.swap.total)}`],
      ],
    },
    {
      title: "NETWORK",
      rows: [
        ["in", formatRate(s.network.rxRate)],
        ["out", formatRate(s.network.txRate)],
        ["received since boot", formatBytes(s.network.rxBytes)],
        ["sent since boot", formatBytes(s.network.txBytes)],
        ["open TCP connections", s.network.connections],
      ],
    },
    {
      title: "MACHINE",
      rows: [
        ["uptime", formatUptime(s.uptime)],
        ["processes", s.processes],
        ...(machine.value
          ? [
              ["updates waiting", machine.value.updates ?? "unknown"],
              ["reboot needed", machine.value.rebootRequired ? `yes${machine.value.rebootPackages.length ? `, for ${machine.value.rebootPackages.join(", ")}` : ""}` : "no"],
            ]
          : []),
      ],
    },
  ];
});

const top = (amount: (p: (typeof pods.value)[number]) => number, show: (n: number) => string) =>
  [...pods.value]
    .map((p) => ({ name: `${p.namespace}/${p.name}`, n: amount(p) }))
    .filter((p) => p.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8)
    .map((p) => [p.name, show(p.n)]);
const consumers = computed(() => [
  {
    title: "TOP PODS BY CPU",
    rows: top(
      (p) => cpuMillis(p.cpu),
      (n) => `${Math.round(n)}m`,
    ),
  },
  { title: "TOP PODS BY MEMORY", rows: top((p) => p.memory ?? 0, formatBytes) },
]);
</script>

<template>
  <div class="space-y-2">
    <Failed :of="['nodes', 'machine']" />
    <div v-for="n in nodes" :key="n.name" class="card strip gap-3">
      <span :class="n.status === 'Ready' ? 'text-emerald-400' : 'text-red-400'">{{ n.status === "Ready" ? "●" : "✕" }}</span>
      <span class="text-zinc-300">{{ n.name }}</span>
      <span class="text-zinc-500"
        >cpu <span class="text-zinc-300">{{ n.cpu !== null ? `${n.cpu.toFixed(0)}m` : "-" }}</span> of {{ n.allocatable.cpu.toFixed(0) }}m</span
      >
      <span class="text-zinc-500"
        >memory <span class="text-zinc-300">{{ n.memory !== null ? formatBytes(n.memory) : "-" }}</span> of {{ formatBytes(n.allocatable.memory) }}</span
      >
      <span class="text-zinc-500"
        >pods <span class="text-zinc-300">{{ pods.filter((p) => p.node === n.name).length }}</span> of {{ n.allocatable.pods }}</span
      >
      <span class="text-zinc-600">{{ n.version }}</span>
      <span class="text-zinc-600">{{ n.os }}</span>
      <span class="text-zinc-600">{{ n.containerRuntime }}</span>
      <span class="text-zinc-600">joined {{ timeAgo(n.age) }} ago</span>
      <span v-for="cond in n.conditions" :key="cond" class="text-red-400">{{ cond }}</span>
    </div>
    <div v-if="system" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
      <div class="card">
        <div class="text-zinc-500 mb-1">CPU {{ system.cpu.percent }}% OF {{ system.cpu.cores }} CORES</div>
        <div v-for="(percent, core) in system.cpu.perCore" :key="core" class="flex items-center gap-2">
          <span class="text-zinc-500 w-12">core {{ core }}</span>
          <div class="h-2 bg-zinc-800 rounded-sm flex-1 overflow-hidden"><div :class="barColor(percent)" class="h-full" :style="{ width: percent + '%' }" /></div>
          <span class="text-zinc-300 w-12 text-right">{{ percent }}%</span>
        </div>
        <div class="kv mt-1">
          <span>load average, 1 / 5 / 15 min</span><span>{{ system.cpu.load1 }} / {{ system.cpu.load5 }} / {{ system.cpu.load15 }}</span>
        </div>
      </div>
      <div v-for="group in [...facts, ...consumers]" :key="group.title" class="card">
        <div class="text-zinc-500 mb-1">{{ group.title }}</div>
        <div v-for="[name, value] in group.rows" :key="name" class="kv">
          <span class="truncate">{{ name }}</span><span>{{ value }}</span>
        </div>
        <div v-if="!group.rows.length" class="text-zinc-600">no usage figures</div>
      </div>
    </div>
    <HistoryPanel class="card" url="/api/history" title="HISTORY" hint="one-minute averages" :series="HISTORY" />
  </div>
</template>
