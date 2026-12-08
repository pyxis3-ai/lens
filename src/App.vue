<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { connect, loadAttacks, loadClusters, loadEvents, loadResources, loadThresholds, loadLLM, loadDisk, loadMachine, panelTab } from "./lib/ws";
import ResourcesPanel from "./components/ResourcesPanel.vue";
import BottomPanel from "./components/BottomPanel.vue";
import Overlays from "./components/Overlays.vue";

const resourcesRef = ref<any>(null);

function loadPanel() {
  if (panelTab.value === "security") loadAttacks();
  if (panelTab.value === "events") loadEvents();
}

function reload() {
  loadResources();
  loadPanel();
}

function refresh() {
  reload();
  loadLLM();
}

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === "k") {
    e.preventDefault();
    resourcesRef.value?.focusSearch();
    return;
  }
  if ((e.target as HTMLElement).closest("input, textarea, select, .xterm")) return;
  if (e.key === "/") {
    e.preventDefault();
    resourcesRef.value?.focusSearch();
  } else if (e.key === "[" || e.key === "]") resourcesRef.value?.cycleTab(e.key === "]" ? 1 : -1);
  else if (e.key === "r") refresh();
}

watch(panelTab, loadPanel);

let refreshInterval: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  connect();
  loadClusters();
  loadThresholds();
  loadDisk();
  loadMachine();
  refresh();
  document.addEventListener("keydown", onKeydown);
  refreshInterval = setInterval(() => document.hidden || reload(), 30000);
});

onUnmounted(() => {
  document.removeEventListener("keydown", onKeydown);
  if (refreshInterval) clearInterval(refreshInterval);
});
</script>

<template>
  <div class="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
    <div class="flex-1 p-2 sm:p-3">
      <ResourcesPanel ref="resourcesRef" />
    </div>
    <BottomPanel />
    <Overlays />
  </div>
</template>
