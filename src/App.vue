<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { connect, loadAttacks, loadClusters, loadEvents, loadResources, loadThresholds, loadLLM, loadDisk, loadMachine, panelTab } from "./lib/ws";
import ResourcesPanel from "./components/ResourcesPanel.vue";
import BottomPanel from "./components/BottomPanel.vue";
import Overlays from "./components/Overlays.vue";

const resourcesRef = ref<any>(null);

const loadPanel = () => (panelTab.value === "security" ? loadAttacks() : panelTab.value === "events" && loadEvents());
const reload = () => (loadResources(), loadPanel());
const refresh = () => (reload(), loadLLM());

function onKeydown(e: KeyboardEvent) {
  const typing = (e.target as HTMLElement).closest("input, textarea, select, .xterm");
  if (((e.metaKey || e.ctrlKey) && e.key === "k") || (!typing && e.key === "/")) {
    e.preventDefault();
    return resourcesRef.value?.focusSearch();
  }
  if (typing) return;
  if (e.key === "[" || e.key === "]") resourcesRef.value?.cycleTab(e.key === "]" ? 1 : -1);
  else if (e.key === "r") refresh();
}

watch(panelTab, loadPanel);

let refreshInterval: ReturnType<typeof setInterval>;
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
  clearInterval(refreshInterval);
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
