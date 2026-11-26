<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { alertThresholds, loadSteal, stealHistory } from "../lib/ws";

defineEmits<{ close: [] }>();

const RANGES = { "24h": 24, "7d": 168, "30d": 720 } as const;
const W = 6;
const H = 56;

const range = ref<keyof typeof RANGES>("24h");
const hover = ref<number | null>(null);
watch(range, (r) => loadSteal(RANGES[r]), { immediate: true });

const cols = computed(() => {
  const h = stealHistory.value;
  if (!h) return [];
  const n = Math.ceil((h.hours * 3600) / h.bucket);
  const start = (Math.floor(Date.now() / 1000 / h.bucket) - n + 1) * h.bucket;
  const out = Array.from({ length: n }, (_, i) => ({ ts: start + i * h.bucket, percent: null as number | null, longestMs: null as number | null }));
  for (const p of h.points) {
    const c = out[(p.ts - start) / h.bucket];
    if (c) Object.assign(c, p);
  }
  return out;
});
const filled = computed(() => cols.value.filter((c) => c.percent !== null) as { ts: number; percent: number; longestMs: number }[]);

const charts = computed(() => {
  const t = alertThresholds.value.steal;
  const pctMax = Math.max(1, (t?.crit ?? 0) * 1.25, ...filled.value.map((c) => c.percent));
  const msMax = Math.max(1, ...filled.value.map((c) => c.longestMs));
  return [
    {
      title: `% of CPU time taken (scale 0-${Math.round(pctMax)}%)`,
      key: "percent" as const,
      max: pctMax,
      lines: t
        ? [
            { v: t.warn, label: `warn ${t.warn}%`, cls: "stroke-amber-500" },
            { v: t.crit, label: `crit ${t.crit}%`, cls: "stroke-red-500" },
          ]
        : [],
    },
    { title: `longest pause in ms (scale 0-${Math.round(msMax)} ms)`, key: "longestMs" as const, max: msMax, lines: [] },
  ];
});

const barHeight = (v: number, max: number) => Math.max(1, (v / max) * H);
const when = (ts: number) => new Date(ts * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

const readout = computed(() => {
  const c = hover.value === null ? null : cols.value[hover.value];
  if (c) return c.percent === null ? `${when(c.ts)} · no samples` : `${when(c.ts)} · ${c.percent}% taken · longest pause ${c.longestMs} ms`;
  const f = filled.value;
  if (!f.length) return "No samples in this range.";
  const avg = f.reduce((s, c) => s + c.percent, 0) / f.length;
  return `average ${avg.toFixed(1)}% taken · worst ${Math.max(...f.map((c) => c.percent))}% · longest pause ${Math.max(...f.map((c) => c.longestMs))} ms`;
});
</script>

<template>
  <div class="bg-zinc-900/50 border border-zinc-800/50 rounded px-3 py-2 text-xs">
    <div class="flex items-center gap-2 mb-1.5">
      <span class="text-zinc-500">CPU STEAL</span>
      <span class="text-zinc-600 hidden sm:inline">time the hypervisor gave to other machines while this one had work to run</span>
      <div class="flex gap-0.5 ml-auto">
        <button
          v-for="(_, r) in RANGES"
          :key="r"
          @click="range = r"
          :class="range === r ? 'bg-zinc-700 text-zinc-200' : 'text-zinc-500 hover:bg-zinc-800'"
          class="px-2 py-0.5 rounded transition-colors"
        >
          {{ r }}
        </button>
      </div>
      <button @click="$emit('close')" class="text-zinc-600 hover:text-zinc-400">close</button>
    </div>
    <div class="text-zinc-300 mb-1.5">{{ readout }}</div>
    <div v-for="c in charts" :key="c.key" class="mb-1.5">
      <div class="text-zinc-600 text-[10px] mb-0.5">{{ c.title }}</div>
      <div class="relative">
        <svg :viewBox="`0 0 ${cols.length * W} ${H}`" preserveAspectRatio="none" class="block w-full h-14" @mouseleave="hover = null">
          <template v-for="(col, i) in cols" :key="col.ts">
            <rect v-if="hover === i" :x="i * W" y="0" :width="W" :height="H" class="fill-zinc-800" />
            <rect v-if="col[c.key] !== null" :x="i * W + 1" :y="H - barHeight(col[c.key]!, c.max)" :width="W - 2" :height="barHeight(col[c.key]!, c.max)" rx="1" class="fill-sky-500" />
          </template>
          <line
            v-for="l in c.lines"
            :key="l.label"
            x1="0"
            :x2="cols.length * W"
            :y1="H - (l.v / c.max) * H"
            :y2="H - (l.v / c.max) * H"
            :class="l.cls"
            stroke-dasharray="4 3"
            vector-effect="non-scaling-stroke"
          />
          <rect v-for="(col, i) in cols" :key="`hit-${col.ts}`" :x="i * W" y="0" :width="W" :height="H" fill="transparent" @mouseenter="hover = i" />
        </svg>
        <span
          v-for="l in c.lines"
          :key="l.label"
          class="absolute right-0 -translate-y-1/2 bg-zinc-900 px-1 text-[10px] text-zinc-400 pointer-events-none"
          :style="{ top: `${(1 - l.v / c.max) * 100}%` }"
          >{{ l.label }}</span
        >
      </div>
    </div>
    <div v-if="cols.length" class="flex justify-between text-[10px] text-zinc-600">
      <span>{{ when(cols[0].ts) }}</span>
      <span>now</span>
    </div>
  </div>
</template>
