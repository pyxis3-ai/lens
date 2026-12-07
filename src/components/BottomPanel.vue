<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { activeAlerts, openPod, panelTab } from "../lib/ws";
import AlertsPanel from "./AlertsPanel.vue";
import LogViewer from "./LogViewer.vue";
import ExecTerminal from "./ExecTerminal.vue";

const TABS = ["alerts", "logs", "shell"] as const;
const height = ref(320);
const container = ref("");
const alertColor = computed(() => (activeAlerts.value.some((a) => a.level === "critical") ? "text-red-400" : "text-amber-400"));

watch(openPod, (pod) => (container.value = pod?.containers[0] ?? ""));

function resize(e: PointerEvent) {
  if (e.buttons) height.value = Math.min(Math.max(window.innerHeight - e.clientY - 28, 120), window.innerHeight - 120);
}

function onKeydown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, select, .xterm")) return;
  if (e.key === "`") panelTab.value = panelTab.value ? null : openPod.value ? "logs" : "alerts";
  else if (e.key === "Escape") panelTab.value = null;
  else if (e.key === "e" && openPod.value) panelTab.value = panelTab.value === "shell" ? "logs" : "shell";
}

onMounted(() => document.addEventListener("keydown", onKeydown));
onUnmounted(() => document.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="sticky bottom-0 z-20 bg-zinc-950 border-t border-zinc-800">
    <div
      v-if="panelTab"
      class="h-1 -mt-0.5 cursor-row-resize hover:bg-emerald-600 transition-colors"
      title="Drag to resize"
      @pointerdown="($event.target as HTMLElement).setPointerCapture($event.pointerId)"
      @pointermove="resize"
    />
    <div class="flex items-center gap-1 px-2 sm:px-3 py-1 text-xs">
      <button
        v-for="t in TABS"
        :key="t"
        @click="panelTab = panelTab === t ? null : t"
        :class="panelTab === t ? 'bg-zinc-700 text-zinc-200' : 'text-zinc-400 hover:bg-zinc-800'"
        class="px-2 py-0.5 uppercase tracking-wider rounded-sm transition-colors"
      >
        {{ t }}<span v-if="t === 'alerts' && activeAlerts.length" :class="alertColor" class="ml-1">{{ activeAlerts.length }}</span>
      </button>
      <span v-if="openPod" class="text-zinc-500 ml-2 truncate">{{ openPod.namespace }}/{{ openPod.name }}</span>
      <select v-if="panelTab === 'shell' && openPod && openPod.containers.length > 1" v-model="container" class="bg-zinc-800 border border-zinc-700 text-zinc-300 rounded px-1 py-0">
        <option v-for="c in openPod.containers" :key="c" :value="c">{{ c }}</option>
      </select>
      <span class="text-zinc-700 ml-auto hidden sm:inline">`:panel e:logs/shell esc:close</span>
      <button @click="panelTab = panelTab ? null : 'alerts'" class="text-zinc-500 hover:text-zinc-300 px-1 ml-auto sm:ml-0" :title="panelTab ? 'Collapse' : 'Expand'">
        {{ panelTab ? "▾" : "▴" }}
      </button>
    </div>
    <div v-if="panelTab" class="overflow-auto border-t border-zinc-800/50" :style="{ height: height + 'px' }">
      <AlertsPanel v-if="panelTab === 'alerts'" />
      <div v-else-if="!openPod" class="p-4 text-zinc-600 text-xs">Click a pod in the list to open its logs or a shell here.</div>
      <LogViewer v-else-if="panelTab === 'logs'" :namespace="openPod.namespace" :pod="openPod.name" />
      <ExecTerminal v-else-if="container" :namespace="openPod.namespace" :pod="openPod.name" :container="container" />
    </div>
  </div>
</template>
