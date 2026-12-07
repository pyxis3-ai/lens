<script setup lang="ts">
import { Bell, HeartPulse, Server, Shield, ScrollText, ChevronDown, ChevronUp } from "@lucide/vue";
import { ref, computed, onMounted, onUnmounted } from "vue";
import { activeAlerts, services, nodes, security, panelTab } from "../lib/ws";
import AlertsPanel from "./AlertsPanel.vue";
import HealthPanel from "./HealthPanel.vue";
import NodeBar from "./NodeBar.vue";
import SecurityTabs from "./SecurityTabs.vue";
import EventsPanel from "./EventsPanel.vue";
import StealPanel from "./StealPanel.vue";
import SystemPanel from "./SystemPanel.vue";

const TABS = ["alerts", "health", "node", "security", "events"] as const;
const ICONS = { alerts: Bell, health: HeartPulse, node: Server, security: Shield, events: ScrollText };
const nodeFaults = computed(() => nodes.value.reduce((n, node) => n + node.conditions.length + (node.status === "Ready" ? 0 : 1), 0));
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
    <div class="flex items-center gap-1 flex-wrap px-2 sm:px-3 py-1 text-xs cursor-pointer" :title="panelTab ? 'Collapse' : 'Expand'" @click="panelTab = panelTab ? null : 'alerts'">
      <button
        v-for="t in TABS"
        :key="t"
        :title="t"
        @click.stop="panelTab = panelTab === t ? null : t"
        :class="panelTab === t ? 'bg-zinc-700 text-zinc-200' : 'text-zinc-400 hover:bg-zinc-800'"
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm transition-colors"
      >
        <component :is="ICONS[t]" :size="14" />
        <span v-if="t === 'alerts' && activeAlerts.length" :class="alertColor">{{ activeAlerts.length }}</span>
        <span v-if="t === 'health' && services.length" :class="healthy === services.length ? 'text-emerald-500' : 'text-red-400'">{{ healthy }}/{{ services.length }}</span>
        <span v-if="t === 'node' && nodeFaults" class="text-red-400">{{ nodeFaults }}</span>
        <span v-if="t === 'security' && security?.totalBanned" class="text-red-300" title="Addresses banned now">{{ security.totalBanned }}</span>
      </button>
      <SystemPanel class="ml-auto" />
      <component :is="panelTab ? ChevronDown : ChevronUp" :size="14" class="text-zinc-500 ml-2" />
    </div>
    <div v-if="panelTab" class="overflow-auto border-t border-zinc-800/50" :style="{ height: height + 'px' }">
      <AlertsPanel v-if="panelTab === 'alerts'" />
      <HealthPanel v-else-if="panelTab === 'health'" :services="services" />
      <NodeBar v-else-if="panelTab === 'node'" />
      <SecurityTabs v-else-if="panelTab === 'security'" />
      <EventsPanel v-else-if="panelTab === 'events'" />
      <StealPanel v-else />
    </div>
  </div>
</template>
