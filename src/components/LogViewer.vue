<script setup lang="ts">
import { ref, computed, watch, nextTick, onUnmounted } from "vue";
import { logLineColor } from "../lib/formatters";
import { getJson } from "../lib/ws";

const props = defineProps<{ namespace: string; pod: string; containers: string[] }>();
const container = ref("");
const previous = ref(false);
const timestamps = ref(false);
const wrap = ref(true);
const full = ref(false);
const autoScroll = ref(true);
const options = { "previous run": previous, timestamps, wrap, "full screen": full, "auto-scroll": autoScroll };
const source = computed(
  () =>
    `/api/logs?namespace=${encodeURIComponent(props.namespace)}&pod=${encodeURIComponent(props.pod)}&tail=300&container=${encodeURIComponent(container.value)}${previous.value ? "&previous=1" : ""}${timestamps.value ? "&timestamps=1" : ""}`,
);
const lines = ref<string[]>([]);
const loading = ref(true);
const error = ref("");
const searchQuery = ref("");
const logEl = ref<HTMLElement | null>(null);
let interval: ReturnType<typeof setInterval> | null = null;

async function fetchLogs() {
  try {
    lines.value = (await getJson(source.value)).lines;
    error.value = "";
  } catch (e) {
    error.value = (e as Error).message;
  }
  loading.value = false;
  if (autoScroll.value) {
    await nextTick();
    scrollToBottom();
  }
}

function scrollToBottom() {
  if (!logEl.value) return;
  const scrollParent = logEl.value.closest(".overflow-auto") || logEl.value.parentElement;
  if (scrollParent) scrollParent.scrollTop = scrollParent.scrollHeight;
}

function startPolling() {
  fetchLogs();
  interval = setInterval(fetchLogs, 3000);
}

function stopPolling() {
  if (interval) clearInterval(interval);
}

const filteredLines = computed(() => {
  if (!searchQuery.value) return lines.value;
  const q = searchQuery.value.toLowerCase();
  return lines.value.filter((l) => l.toLowerCase().includes(q));
});

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function highlightLine(line: string): string {
  const safe = escapeHtml(line);
  if (!searchQuery.value) return safe;
  try {
    const escapedQuery = escapeHtml(searchQuery.value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${escapedQuery})`, "gi"), '<mark class="bg-amber-500/30 text-amber-200">$1</mark>');
  } catch {
    return safe;
  }
}

watch(
  () => `${props.namespace}/${props.pod}`,
  () => {
    container.value = "";
    previous.value = false;
    searchQuery.value = "";
  },
);
watch(
  source,
  () => {
    loading.value = true;
    lines.value = [];
    stopPolling();
    startPolling();
  },
  { immediate: true },
);

onUnmounted(stopPolling);
</script>

<template>
  <div :class="full && 'fixed inset-0 z-40 overflow-auto bg-zinc-950'">
    <div class="strip gap-2 px-3 py-1 text-xs text-zinc-500 border-b border-zinc-800/50" :class="full && 'sticky top-0 bg-zinc-950'">
      <span>logs</span>
      <select v-if="containers.length > 1" v-model="container" class="field" title="Container" @click.stop>
        <option value="">every container</option>
        <option v-for="c in containers" :key="c" :value="c">{{ c }}</option>
      </select>
      <span class="text-zinc-600">{{ searchQuery ? `${filteredLines.length}/` : "" }}{{ lines.length }}</span>
      <input v-model="searchQuery" placeholder="grep..." class="bg-transparent border-b border-zinc-700 text-xs px-1 py-0 text-zinc-300 outline-none w-24 sm:w-32" />
      <label v-for="(option, label) in options" :key="label" class="first-of-type:ml-auto flex items-center gap-1 cursor-pointer shrink-0">
        <input v-model="option.value" type="checkbox" class="accent-emerald-500" />
        <span>{{ label }}</span>
      </label>
    </div>
    <div v-if="error" class="px-3 py-1 text-xs text-red-400">Could not load the logs: {{ error }}</div>
    <div v-if="loading" class="p-4 text-zinc-600 text-xs animate-pulse">loading...</div>
    <div v-else ref="logEl" class="p-2 bg-zinc-950">
      <pre
        class="text-xs leading-relaxed"
        :class="wrap ? 'whitespace-pre-wrap' : 'whitespace-pre overflow-x-auto'"
      ><template v-for="(line, i) in filteredLines" :key="i"><span :class="logLineColor(line)" v-html="highlightLine(line)"></span>
</template></pre>
      <div v-if="searchQuery && filteredLines.length === 0" class="text-zinc-600 mt-2">no matches for "{{ searchQuery }}"</div>
    </div>
  </div>
</template>
