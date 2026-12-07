<script setup lang="ts">
import { computed } from "vue";
import { alertThresholds } from "../lib/ws";
import HistoryPanel from "./HistoryPanel.vue";

const series = computed(() => {
  const t = alertThresholds.value.steal;
  return [
    {
      key: "percent",
      label: "CPU time taken",
      format: (n: number) => `${n}%`,
      lines: t && [
        { v: t.warn, label: `warn ${t.warn}%`, cls: "stroke-amber-500" },
        { v: t.crit, label: `crit ${t.crit}%`, cls: "stroke-red-500" },
      ],
    },
    { key: "longestMs", label: "longest pause", format: (n: number) => `${n} ms` },
  ];
});
</script>

<template>
  <HistoryPanel url="/api/steal" title="CPU STEAL" hint="time the hypervisor gave to other machines while this one had work to run" :series="series" />
</template>
