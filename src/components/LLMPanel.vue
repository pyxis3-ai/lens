<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { onMounted, computed } from "vue";
import { llmEndpoints, llmLoading, loadLLM, namespaceFilter } from "../lib/ws";
import Failed from "./Failed.vue";

onMounted(() => llmEndpoints.value.length || loadLLM());

const filtered = computed(() => (namespaceFilter.value ? llmEndpoints.value.filter((e) => e.namespace === namespaceFilter.value) : llmEndpoints.value));
const totalModels = computed(() => new Set(filtered.value.flatMap((e) => e.models)).size);
const RUNTIME_COLORS: Record<string, string> = {
  vllm: "text-emerald-400",
  tgi: "text-amber-400",
  "llama.cpp": "text-orange-400",
  ollama: "text-blue-400",
  sglang: "text-fuchsia-400",
  triton: "text-cyan-400",
};
const latencyColor = (ms: number) => (ms < 50 ? "text-emerald-400" : ms < 200 ? "text-amber-400" : "text-red-400");
import Heads from "./Heads";
</script>

<template>
  <div>
    <div class="strip gap-3 mb-2 text-xs">
      <span class="text-zinc-500">
        <span class="text-zinc-300">{{ filtered.length }}</span> endpoint{{ filtered.length === 1 ? "" : "s" }} , <span class="text-zinc-300">{{ totalModels }}</span> model{{
          totalModels === 1 ? "" : "s"
        }}
      </span>
      <span v-if="llmLoading" class="text-zinc-600 animate-pulse">scanning…</span>
      <Failed :of="['model endpoints']" />
      <button @click="loadLLM(true)" class="ml-auto text-zinc-600 hover:text-emerald-400" title="Force re-scan (bypass 30s cache)"><RefreshCw :size="13" /></button>
    </div>

    <div v-if="filtered.length === 0 && !llmLoading" class="text-xs text-zinc-600 py-3 px-2 italic">
      No OpenAI-compatible inference endpoints discovered. lens probes every cluster Service on its declared TCP ports for <code class="text-zinc-500">/v1/models</code> - deploy vLLM / TGI / llama.cpp
      / Ollama and they'll appear here.
    </div>

    <div v-else class="overflow-x-auto">
      <table class="data">
        <Heads :of="['NS', 'SERVICE', ['PORT', 'text-right'], 'RUNTIME', 'MODELS', ['LATENCY', 'text-right'], 'IMAGE']" />
        <tbody>
          <tr v-for="e in filtered" :key="`${e.namespace}/${e.service}:${e.port}`" class="row-hover">
            <td class="text-zinc-500">{{ e.namespace }}</td>
            <td class="text-zinc-300">{{ e.service }}</td>
            <td class="text-right text-zinc-400">{{ e.port }}</td>
            <td class="font-medium" :class="RUNTIME_COLORS[e.runtime] ?? 'text-zinc-500'">{{ e.runtime }}</td>
            <td class="text-zinc-400 max-w-md">
              <span v-for="m in e.models.slice(0, 3)" :key="m" class="inline-block bg-zinc-800/60 px-1.5 py-0.5 rounded mr-1 text-zinc-300">{{ m }}</span>
              <span v-if="e.models.length > 3" class="text-zinc-600">+{{ e.models.length - 3 }}</span>
            </td>
            <td class="text-right font-mono" :class="latencyColor(e.latencyMs)">{{ e.latencyMs }}ms</td>
            <td class="text-zinc-600 max-w-64 truncate" :title="e.servedBy">{{ e.servedBy || "-" }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="text-xs text-zinc-700 mt-3 px-2">
      In-cluster probe of <code class="text-zinc-500">/v1/models</code> on every Service. Cached 30s. No tokens are spent - only the model-list endpoint is hit.
    </p>
  </div>
</template>
