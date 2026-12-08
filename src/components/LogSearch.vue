<script setup lang="ts">
import { ref } from "vue";
import { getJson, namespaceFilter } from "../lib/ws";
import { logLineColor, timeAgo } from "../lib/formatters";
import { load } from "../lib/ui";
import Failed from "./Failed.vue";

type Hit = { time: string; namespace: string; pod: string; container: string; run: number; line: string };
const query = ref("");
const hits = ref<Hit[] | null>(null);
const cut = ref("");
const searching = ref(false);

async function search() {
  if (!query.value.trim()) return;
  searching.value = true;
  hits.value = null;
  await load(
    "the log search",
    async () => ({ hits: hits.value, cut: cut.value } = await getJson(`/api/logs/search?q=${encodeURIComponent(query.value)}&namespace=${encodeURIComponent(namespaceFilter.value)}`)),
  );
  searching.value = false;
}
import Heads from "./Heads";
</script>

<template>
  <div>
    <div class="strip gap-3 mb-2">
      <span class="text-zinc-500">LOGS</span>
      <input v-model="query" type="search" placeholder="Text to find in every pod's logs, then Enter" class="field placeholder-zinc-600 w-64 sm:w-96" @keydown.enter="search" />
      <span class="text-zinc-600">{{ namespaceFilter ? `in ${namespaceFilter}` : "all namespaces" }}, earlier runs of each container included</span>
      <span v-if="searching" class="text-zinc-600 animate-pulse">searching...</span>
      <span v-else-if="hits" class="text-zinc-400 ml-auto"
        >{{ hits.length }} lines<span v-if="cut" class="text-amber-400 ml-1">({{ cut }}; narrow the search)</span></span
      >
    </div>
    <Failed :of="['the log search']" />
    <table v-if="hits?.length" class="data">
      <Heads :of="['AGE', 'NS', 'POD', 'CONTAINER', ['LINE', 'w-full']]" />
      <tbody>
        <tr v-for="(h, i) in hits" :key="i" class="row-hover align-top">
          <td class="text-zinc-600 whitespace-nowrap" :title="h.time">{{ timeAgo(h.time) }}</td>
          <td class="text-zinc-500 whitespace-nowrap">{{ h.namespace }}</td>
          <td class="text-zinc-300 whitespace-nowrap">{{ h.pod }}</td>
          <td class="text-zinc-500 whitespace-nowrap">
            {{ h.container }}<span v-if="h.run" class="text-zinc-600 ml-1" title="Number of the container's run; it has restarted since">run {{ h.run }}</span>
          </td>
          <td class="whitespace-pre-wrap break-all" :class="logLineColor(h.line)">{{ h.line }}</td>
        </tr>
      </tbody>
    </table>
    <div v-else-if="hits" class="text-zinc-600">no line contains that text</div>
  </div>
</template>
