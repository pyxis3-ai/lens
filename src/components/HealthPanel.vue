<script setup lang="ts">
import { computed } from "vue";
import type { ServiceHealth } from "../lib/types";

const props = defineProps<{ services: ServiceHealth[] }>();
const sorted = computed(() => [...props.services].sort((a, b) => Number(a.ok) - Number(b.ok) || a.host.localeCompare(b.host)));
</script>

<template>
  <div class="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-x-6 px-3 py-2 text-xs">
    <a
      v-for="svc in sorted"
      :key="svc.host"
      :href="`https://${svc.host}`"
      target="_blank"
      class="flex items-center gap-2 py-0.5 px-1 -mx-1 rounded border-b border-zinc-900 hover:bg-zinc-800/50 transition-colors"
      :title="svc.error || `${svc.host} ${svc.status} ${svc.latency}ms`"
    >
      <span :class="svc.ok ? 'text-emerald-500' : 'text-red-500'">{{ svc.ok ? "●" : "✕" }}</span>
      <span :class="svc.ok ? 'text-zinc-300' : 'text-red-400'" class="flex-1 truncate">{{ svc.host }}</span>
      <span v-if="svc.error" class="text-red-400/70 truncate max-w-32">{{ svc.error }}</span>
      <span :class="svc.status >= 400 ? 'text-amber-400' : 'text-zinc-500'" class="w-7 text-right">{{ svc.status || "err" }}</span>
      <span class="text-zinc-600 w-14 text-right">{{ svc.latency }}ms</span>
    </a>
  </div>
</template>
