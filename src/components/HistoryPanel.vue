<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getJson } from "../lib/ws";
import { load } from "../lib/ui";
import Failed from "./Failed.vue";
import type { History } from "../lib/types";

type Series = { key: string; label: string; format: (n: number) => string; lines?: { v: number; label: string; cls: string }[] };
const props = defineProps<{ url: string; title: string; hint?: string; series: Series[] }>();

const RANGES = { "24h": 24, "7d": 168, "30d": 720 } as const;
const W = 6;
const H = 56;

const range = ref<keyof typeof RANGES>("24h");
const hover = ref<number | null>(null);
const history = ref<History | null>(null);
const what = computed(() => `the ${props.title.toLowerCase()} charts`);
watch(
  range,
  (r) =>
    load(what.value, async () => {
      const got = await getJson(`${props.url}?hours=${RANGES[r]}`);
      if (range.value === r) history.value = got;
    }),
  { immediate: true },
);

const cols = computed(() => {
  const h = history.value;
  if (!h) return [];
  const n = Math.ceil((h.hours * 3600) / h.bucket);
  const start = (Math.floor(Date.now() / 1000 / h.bucket) - n + 1) * h.bucket;
  const out: (History["points"][number] | null)[] = Array(n).fill(null);
  for (const p of h.points) if (out[(p.ts - start) / h.bucket] === null) out[(p.ts - start) / h.bucket] = p;
  return out.map((point, i) => ({ ts: start + i * h.bucket, point }));
});
const filled = computed(() => cols.value.flatMap((c) => c.point ?? []));

const charts = computed(() =>
  props.series.map((s) => {
    const values = filled.value.map((p) => p[s.key]);
    const max = Math.max(1, ...(s.lines ?? []).map((l) => l.v * 1.25), ...values);
    const average = Math.round((values.reduce((a, v) => a + v, 0) / values.length) * 10) / 10;
    return { ...s, max, summary: values.length ? `average ${s.format(average)}, highest ${s.format(Math.max(...values))}` : "" };
  }),
);

const barHeight = (v: number, max: number) => Math.max(1, (v / max) * H);
const when = (ts: number) => new Date(ts * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

const readout = computed(() => {
  const c = hover.value === null ? null : cols.value[hover.value];
  if (c) return `${when(c.ts)} · ${c.point ? props.series.map((s) => `${s.label} ${s.format(c.point![s.key])}`).join(" · ") : "no samples"}`;
  return filled.value.length ? "Point at a bar for that moment." : "No samples in this range.";
});
</script>

<template>
  <div>
    <div class="strip gap-2 mb-1.5">
      <span class="text-zinc-500">{{ title }}</span>
      <span v-if="hint" class="text-zinc-600">{{ hint }}</span>
      <div class="flex gap-0.5 ml-auto">
        <button v-for="(_, r) in RANGES" :key="r" class="tab" :class="{ 'tab-on': range === r }" @click="range = r">{{ r }}</button>
      </div>
    </div>
    <Failed :of="[what]" />
    <div class="mb-1.5" :class="hover === null ? 'text-zinc-600' : 'text-zinc-300'">{{ readout }}</div>
    <div class="grid grid-cols-1 gap-x-6" :class="series.length > 2 && 'lg:grid-cols-2'">
      <div v-for="c in charts" :key="c.key" class="mb-1.5">
        <div class="text-zinc-500 mb-0.5">
          {{ c.label }} <span class="text-zinc-300">{{ c.summary }}</span> <span class="text-zinc-600 text-[10px]">scale 0 to {{ c.format(Math.round(c.max)) }}</span>
        </div>
        <div class="relative pr-14">
          <svg :viewBox="`0 0 ${cols.length * W} ${H}`" preserveAspectRatio="none" class="block w-full h-14" @mouseleave="hover = null">
            <template v-for="(col, i) in cols" :key="col.ts">
              <rect v-if="hover === i" :x="i * W" y="0" :width="W" :height="H" class="fill-zinc-800" />
              <rect v-if="col.point" :x="i * W + 1" :y="H - barHeight(col.point[c.key], c.max)" :width="W - 2" :height="barHeight(col.point[c.key], c.max)" rx="1" class="fill-sky-500" />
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
          <span v-for="l in c.lines" :key="l.label" class="absolute right-0 -translate-y-1/2 whitespace-nowrap text-[10px] text-zinc-400" :style="{ top: `${(1 - l.v / c.max) * 100}%` }">{{
            l.label
          }}</span>
        </div>
      </div>
    </div>
    <div v-if="cols.length" class="flex justify-between pr-14 text-[10px] text-zinc-600">
      <span>{{ when(cols[0].ts) }}</span>
      <span>now</span>
    </div>
  </div>
</template>
