<script setup lang="ts">
import { Boxes } from "@lucide/vue";
import { onMounted, onUnmounted, ref, computed, watch } from "vue";
import { connect, pods, loadAttacks, loadEvents, loadResources, loadThresholds, loadLLM, namespaceFilter, searchFilter, panelTab } from "./lib/ws";
import ResourcesPanel from "./components/ResourcesPanel.vue";
import BottomPanel from "./components/BottomPanel.vue";

const searchEl = ref<HTMLInputElement | null>(null);
const resourcesRef = ref<any>(null);

const allNamespaces = computed(() => [...new Set(pods.value.map((p) => p.namespace))].sort());
const podCount = computed(() => pods.value.length);
const runningCount = computed(() => pods.value.filter((p) => p.status === "Running" && p.ready).length);
const issueCount = computed(() => pods.value.filter((p) => p.status !== "Running" || !p.ready || p.restarts > 0).length);

function loadPanel() {
  if (panelTab.value === "security") loadAttacks();
  if (panelTab.value === "events") loadEvents();
}

function refresh() {
  loadResources();
  loadLLM();
  loadPanel();
}

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === "k") {
    e.preventDefault();
    searchEl.value?.focus();
    return;
  }
  if ((e.target as HTMLElement).closest("input, textarea, select, .xterm")) return;
  if (e.key === "/") {
    e.preventDefault();
    searchEl.value?.focus();
  } else if (e.key === "[" || e.key === "]") resourcesRef.value?.cycleTab(e.key === "]" ? 1 : -1);
  else if (e.key === "r") refresh();
}

watch(panelTab, loadPanel);

let refreshInterval: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  connect();
  loadThresholds();
  refresh();
  document.addEventListener("keydown", onKeydown);
  refreshInterval = setInterval(refresh, 30000);
});

onUnmounted(() => {
  document.removeEventListener("keydown", onKeydown);
  if (refreshInterval) clearInterval(refreshInterval);
});
</script>

<template>
  <div class="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
    <div class="flex-1 p-2 sm:p-3 space-y-2">
      <div class="flex items-center gap-2 border-b border-zinc-800 pb-1.5 pt-1 text-xs">
        <span class="text-zinc-400 inline-flex items-center gap-1" title="Pods ready of all pods, then pods that are not ready or have restarted">
          <Boxes :size="14" />{{ runningCount }}/{{ podCount }}<span v-if="issueCount" class="text-amber-300">{{ issueCount }}</span>
        </span>
        <select v-model="namespaceFilter" class="bg-zinc-800 border border-zinc-700 text-zinc-400 rounded px-1.5 py-0.5 max-w-28">
          <option value="">all ns</option>
          <option v-for="ns in allNamespaces" :key="ns" :value="ns">{{ ns }}</option>
        </select>
        <input
          ref="searchEl"
          v-model="searchFilter"
          type="search"
          placeholder="Search name or namespace"
          title="Filters every resource list (⌘K or /)"
          class="bg-zinc-800 border border-zinc-700 text-zinc-300 placeholder-zinc-600 rounded px-1.5 py-0.5 w-28 sm:w-56 outline-none focus:border-emerald-600"
          @keydown.escape="searchEl?.blur()"
        />
        <span class="text-zinc-700 hidden sm:inline ml-auto">[/]:kind j/k:nav enter:open x:containers r:refresh /:search `:panel</span>
      </div>

      <ResourcesPanel ref="resourcesRef" />
    </div>
    <BottomPanel />
  </div>
</template>
