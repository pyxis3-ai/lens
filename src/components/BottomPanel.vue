<script setup lang="ts">
import { Bell, HeartPulse, Server, Shield, ScrollText, Terminal, HardDrive, ChevronDown, ChevronUp } from "@lucide/vue";
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { activeAlerts, services, nodes, security, panelTab, diskReport } from "../lib/ws";
import AlertsPanel from "./AlertsPanel.vue";
import HealthPanel from "./HealthPanel.vue";
import NodePanel from "./NodePanel.vue";
import SecurityTabs from "./SecurityTabs.vue";
import EventsPanel from "./EventsPanel.vue";
import ExecTerminal from "./ExecTerminal.vue";
import DiskPanel from "./DiskPanel.vue";
import StealPanel from "./StealPanel.vue";
import SystemPanel from "./SystemPanel.vue";

const HOST_TABS = ["terminal", "disk"] as const;
const ICONS = { alerts: Bell, health: HeartPulse, node: Server, security: Shield, events: ScrollText, terminal: Terminal, disk: HardDrive };
const TITLES = { alerts: "Alerts", health: "Health of every host", node: "Node", security: "Security", events: "Events and certificates", terminal: "Terminal on the server", disk: "Disk" };
const tabs = computed(() => (["alerts", "health", "node", "security", "events"] as const).concat(diskReport.value?.available ? HOST_TABS : ([] as never[])));
const nodeFaults = computed(() => nodes.value.reduce((n, node) => n + node.conditions.length + (node.status === "Ready" ? 0 : 1), 0));
const height = ref(320);
const alertColor = computed(() => (activeAlerts.value.some((a) => a.level === "critical") ? "text-red-400" : "text-amber-400"));
const healthy = computed(() => services.value.filter((s) => s.ok).length);
const terminalStarted = ref(false);
watch(panelTab, (tab) => (terminalStarted.value ||= tab === "terminal"));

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
  <div class="sticky bottom-0 z-20 bg-zinc-950 border-t border-zinc-800 text-xs">
    <div
      v-if="panelTab"
      class="h-1 -mt-0.5 cursor-row-resize hover:bg-emerald-600 transition-colors"
      title="Drag to resize"
      @pointerdown="($event.target as HTMLElement).setPointerCapture($event.pointerId)"
      @pointermove="resize"
    />
    <div class="flex items-center gap-1 flex-wrap px-2 sm:px-3 py-1 cursor-pointer" :title="panelTab ? 'Collapse' : 'Expand'" @click="panelTab = panelTab ? null : 'alerts'">
      <button v-for="t in tabs" :key="t" :title="TITLES[t]" class="tab" :class="{ 'tab-on': panelTab === t }" @click.stop="panelTab = panelTab === t ? null : t">
        <component :is="ICONS[t]" :size="14" />
        <span v-if="t === 'alerts' && activeAlerts.length" :class="alertColor">{{ activeAlerts.length }}</span>
        <span v-if="t === 'health' && services.length" :class="healthy === services.length ? 'text-emerald-500' : 'text-red-400'">{{ healthy }}/{{ services.length }}</span>
        <span v-if="t === 'node' && nodeFaults" class="text-red-400">{{ nodeFaults }}</span>
        <span v-if="t === 'security' && security?.totalBanned" class="text-red-300" title="Addresses banned now">{{ security.totalBanned }}</span>
      </button>
      <SystemPanel class="ml-auto" />
      <component :is="panelTab ? ChevronDown : ChevronUp" :size="14" class="text-zinc-500 ml-2" />
    </div>
    <div v-show="panelTab" class="border-t border-zinc-800/50" :style="{ height: height + 'px' }">
      <ExecTerminal v-if="terminalStarted" v-show="panelTab === 'terminal'" path="/ws/node" />
      <div v-if="panelTab !== 'terminal'" class="h-full overflow-auto px-3 py-2">
        <AlertsPanel v-if="panelTab === 'alerts'" />
        <HealthPanel v-else-if="panelTab === 'health'" :services="services" />
        <NodePanel v-else-if="panelTab === 'node'" />
        <SecurityTabs v-else-if="panelTab === 'security'" />
        <EventsPanel v-else-if="panelTab === 'events'" />
        <DiskPanel v-else-if="panelTab === 'disk'" />
        <StealPanel v-else-if="panelTab === 'steal'" />
      </div>
    </div>
  </div>
</template>
