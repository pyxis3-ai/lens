<script setup lang="ts">
import { computed, ref } from "vue";
import type { SystemMetrics } from "../lib/types";
import { formatUptime, formatRate, barColor, metricColor } from "../lib/formatters";
import { alertThresholds, connected } from "../lib/ws";
import StealPanel from "./StealPanel.vue";

defineProps<{ data: SystemMetrics | null }>();
const showSteal = ref(false);
const st = computed(() => alertThresholds.value.steal);
</script>

<template>
  <div v-if="data" class="px-3 sm:px-4 py-1.5 text-xs flex items-center gap-3 flex-wrap">
    <div class="flex items-center gap-1">
      <span class="text-zinc-500">CPU</span>
      <div class="h-3 bg-zinc-800 rounded-sm w-12 overflow-hidden relative">
        <div :class="barColor(data.cpu.percent)" class="h-full" :style="{ width: data.cpu.percent + '%' }" />
        <span class="absolute inset-0 flex items-center justify-center text-[9px] text-zinc-300 mix-blend-difference">{{ data.cpu.percent }}%</span>
      </div>
    </div>
    <button
      v-if="data.cpu.steal"
      @click="showSteal = !showSteal"
      class="flex items-center gap-1 hover:bg-zinc-800 rounded px-1 -mx-1"
      :title="`The hypervisor took ${data.cpu.steal.percent}% of CPU time across the last ${data.cpu.steal.samples} samples; longest pause ${data.cpu.steal.longestMs} ms. Click for history.`"
    >
      <span class="text-zinc-500">STL</span>
      <div class="h-3 bg-zinc-800 rounded-sm w-10 overflow-hidden">
        <div :class="barColor(data.cpu.steal.percent, st?.warn, st?.crit)" class="h-full" :style="{ width: data.cpu.steal.percent + '%' }" />
      </div>
      <span :class="metricColor(data.cpu.steal.percent, st?.warn, st?.crit)">{{ data.cpu.steal.percent }}%</span>
      <span class="text-zinc-600">{{ data.cpu.steal.longestMs }}ms</span>
    </button>
    <div class="flex items-center gap-1">
      <span class="text-zinc-500">MEM</span>
      <div class="h-3 bg-zinc-800 rounded-sm w-12 overflow-hidden relative">
        <div :class="barColor(data.memory.percent)" class="h-full" :style="{ width: data.memory.percent + '%' }" />
        <span class="absolute inset-0 flex items-center justify-center text-[9px] text-zinc-300 mix-blend-difference">{{ data.memory.percent }}%</span>
      </div>
    </div>
    <div class="flex items-center gap-1">
      <span class="text-zinc-500">SWP</span>
      <div class="h-3 bg-zinc-800 rounded-sm w-10 overflow-hidden"><div :class="barColor(data.swap.percent, 20, 50)" class="h-full" :style="{ width: data.swap.percent + '%' }" /></div>
      <span :class="metricColor(data.swap.percent, 20, 50)">{{ data.swap.percent }}%</span>
    </div>
    <div class="flex items-center gap-1">
      <span class="text-zinc-500">DSK</span>
      <div class="h-3 bg-zinc-800 rounded-sm w-10 overflow-hidden"><div :class="barColor(data.disk.percent, 70, 90)" class="h-full" :style="{ width: data.disk.percent + '%' }" /></div>
      <span :class="metricColor(data.disk.percent, 70, 90)">{{ data.disk.percent }}%</span>
    </div>
    <div class="flex items-center gap-2 text-zinc-600 ml-auto">
      <span><span class="text-emerald-400">↓</span>{{ formatRate(data.network.rxRate) }}</span>
      <span><span class="text-blue-400">↑</span>{{ formatRate(data.network.txRate) }}</span>
      <span>tcp:{{ data.network.connections }}</span>
      <span>load:{{ data.cpu.load1.toFixed(1) }}</span>
      <span>up:{{ formatUptime(data.uptime) }}</span>
      <span :class="connected ? 'text-emerald-400' : 'text-red-400'" :title="connected ? 'Live' : 'Reconnecting'">{{ connected ? "●" : "○" }}</span>
    </div>
  </div>
  <div v-else class="px-3 sm:px-4 py-1.5 text-zinc-600 text-xs animate-pulse">connecting...</div>
  <StealPanel v-if="data?.cpu.steal && showSteal" @close="showSteal = false" />
</template>
