<script setup lang="ts">
import { Cpu, Hourglass, MemoryStick, ArrowLeftRight, HardDrive, Network, Gauge, Clock, ArrowDown, ArrowUp } from "@lucide/vue";
import { computed } from "vue";
import { formatUptime, formatRate, barColor, metricColor } from "../lib/formatters";
import { alertThresholds, connected, nodes, panelTab, system } from "../lib/ws";

type Tab = NonNullable<typeof panelTab.value>;
const st = computed(() => alertThresholds.value.steal);
const nodeFaults = computed(() => nodes.value.reduce((n, node) => n + node.conditions.length + (node.status === "Ready" ? 0 : 1), 0));
const open = (tab: Tab) => (panelTab.value = panelTab.value === tab ? null : tab);
</script>

<template>
  <div v-if="system" class="flex items-center gap-3 flex-wrap justify-end">
    <button class="metric gap-3" :class="{ 'tab-on': panelTab === 'node' }" title="The node: cores, memory, network, load and the pods using most" @click.stop="open('node')">
      <span v-if="nodeFaults" class="text-red-400" title="Node conditions that need attention">{{ nodeFaults }}</span>
      <span class="flex items-center gap-1" title="CPU">
        <Cpu :size="13" class="text-zinc-500" />
        <span class="h-3 bg-zinc-800 rounded-sm w-12 overflow-hidden relative">
          <span :class="barColor(system.cpu.percent)" class="block h-full" :style="{ width: system.cpu.percent + '%' }" />
          <span class="absolute inset-0 flex items-center justify-center text-[9px] text-zinc-300 mix-blend-difference">{{ system.cpu.percent }}%</span>
        </span>
      </span>
      <span class="flex items-center gap-1" title="Memory">
        <MemoryStick :size="13" class="text-zinc-500" />
        <span class="h-3 bg-zinc-800 rounded-sm w-12 overflow-hidden relative">
          <span :class="barColor(system.memory.percent)" class="block h-full" :style="{ width: system.memory.percent + '%' }" />
          <span class="absolute inset-0 flex items-center justify-center text-[9px] text-zinc-300 mix-blend-difference">{{ system.memory.percent }}%</span>
        </span>
      </span>
      <span class="flex items-center gap-1" title="Swap">
        <ArrowLeftRight :size="13" class="text-zinc-500" />
        <span :class="metricColor(system.swap.percent, 20, 50)">{{ system.swap.percent }}%</span>
      </span>
      <span class="hidden md:flex items-center gap-2 text-zinc-500">
        <span title="Network in"><ArrowDown :size="12" class="text-emerald-400" />{{ formatRate(system.network.rxRate) }}</span>
        <span title="Network out"><ArrowUp :size="12" class="text-blue-400" />{{ formatRate(system.network.txRate) }}</span>
        <span title="Open TCP connections"><Network :size="12" /> {{ system.network.connections }}</span>
        <span title="Load average, 1 minute"><Gauge :size="12" /> {{ system.cpu.load1.toFixed(1) }}</span>
        <span title="Uptime"><Clock :size="12" /> {{ formatUptime(system.uptime) }}</span>
      </span>
    </button>
    <button
      v-if="system.cpu.steal"
      class="metric"
      :class="{ 'tab-on': panelTab === 'steal' }"
      :title="`CPU steal: the hypervisor took ${system.cpu.steal.percent}% of CPU time across the last ${system.cpu.steal.samples} samples; longest pause ${system.cpu.steal.longestMs} ms. Click for history.`"
      @click.stop="open('steal')"
    >
      <Hourglass :size="13" class="text-zinc-500" />
      <span class="h-3 bg-zinc-800 rounded-sm w-10 overflow-hidden">
        <span :class="barColor(system.cpu.steal.percent, st?.warn, st?.crit)" class="block h-full" :style="{ width: system.cpu.steal.percent + '%' }" />
      </span>
      <span :class="metricColor(system.cpu.steal.percent, st?.warn, st?.crit)">{{ system.cpu.steal.percent }}%</span>
      <span class="text-zinc-600">{{ system.cpu.steal.longestMs }}ms</span>
    </button>
    <button class="metric" :class="{ 'tab-on': panelTab === 'disk' }" title="Disk: what takes the space" @click.stop="open('disk')">
      <HardDrive :size="13" class="text-zinc-500" />
      <span class="h-3 bg-zinc-800 rounded-sm w-10 overflow-hidden"><span :class="barColor(system.disk.percent, 70, 90)" class="block h-full" :style="{ width: system.disk.percent + '%' }" /></span>
      <span :class="metricColor(system.disk.percent, 70, 90)">{{ system.disk.percent }}%</span>
    </button>
    <span :class="connected ? 'text-emerald-400' : 'text-red-400'" :title="connected ? 'Live' : 'Reconnecting'">{{ connected ? "●" : "○" }}</span>
  </div>
  <div v-else class="text-zinc-600 animate-pulse">connecting...</div>
</template>
