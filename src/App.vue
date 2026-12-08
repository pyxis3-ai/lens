<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { connect, loadClusters, loadThresholds, loadDisk, loadMachine, refresh, reload } from "./lib/ws";
import ResourcesPanel from "./components/ResourcesPanel.vue";
import BottomPanel from "./components/BottomPanel.vue";
import Overlays from "./components/Overlays.vue";

const resourcesRef = ref<any>(null);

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
