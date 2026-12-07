<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { activeAlerts, services, panelTab } from "../lib/ws";
import AlertsPanel from "./AlertsPanel.vue";
import HealthPanel from "./HealthPanel.vue";

const TABS = ["alerts", "health"] as const;
const height = ref(320);
const alertColor = computed(() => (activeAlerts.value.some((a) => a.level === "critical") ? "text-red-400" : "text-amber-400"));
const healthy = computed(() => services.value.filter((s) => s.ok).length);

function resize(e: PointerEvent) {
  if (e.buttons) height.value = Math.min(Math.max(window.innerHeight - e.clientY - 28, 120), window.innerHeight - 120);
}

function onKeydown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, select, .xterm")) return;
  if (e.key === "`") panelTab.value = panelTab.value ? null : "alerts";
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
        {{ t }}
        <span v-if="t === 'alerts' && activeAlerts.length" :class="alertColor">{{ activeAlerts.length }}</span>
        <span v-if="t === 'health' && services.length" :class="healthy === services.length ? 'text-emerald-500' : 'text-red-400'">{{ healthy }}/{{ services.length }}</span>
      </button>
      <span class="text-zinc-700 ml-auto hidden sm:inline">`:panel</span>
      <button @click="panelTab = panelTab ? null : 'alerts'" class="text-zinc-500 hover:text-zinc-300 px-1 ml-auto sm:ml-0" :title="panelTab ? 'Collapse' : 'Expand'">
        {{ panelTab ? "▾" : "▴" }}
      </button>
    </div>
    <div v-if="panelTab" class="overflow-auto border-t border-zinc-800/50" :style="{ height: height + 'px' }">
      <AlertsPanel v-if="panelTab === 'alerts'" />
      <HealthPanel v-else :services="services" />
    </div>
  </div>
</template>
