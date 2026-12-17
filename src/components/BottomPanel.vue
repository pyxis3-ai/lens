<script setup lang="ts">
import { Bell, HeartPulse, Shield, ScrollText, FileSearch, Terminal, ChevronDown, ChevronUp } from "@lucide/vue";
import { ref, computed, defineAsyncComponent, watch, onMounted, onUnmounted } from "vue";
import { activeAlerts, events, services, security, panelTab, hostAccess } from "../lib/ws";
import AlertsPanel from "./AlertsPanel.vue";
import HealthPanel from "./HealthPanel.vue";
import NodePanel from "./NodePanel.vue";
import SecurityTabs from "./SecurityTabs.vue";
import EventsPanel from "./EventsPanel.vue";
import DiskPanel from "./DiskPanel.vue";
import LogSearch from "./LogSearch.vue";
import StealPanel from "./StealPanel.vue";
import SystemPanel from "./SystemPanel.vue";

const ICONS = { alerts: Bell, health: HeartPulse, security: Shield, events: ScrollText, logs: FileSearch, terminal: Terminal };
const TITLES = { alerts: "Alerts", health: "Health of every host", security: "Security", events: "Events", logs: "Search the logs of every pod", terminal: "Terminal on the server" };
const tabs = computed(() => [...(["alerts", "health", "security", "events", "logs"] as const), ...(hostAccess.value ? (["terminal"] as const) : [])]);
const ExecTerminal = defineAsyncComponent(() => import("./ExecTerminal.vue"));
const height = ref(320);
const alerts = computed(() => activeAlerts.value.filter((a) => !a.dismissed));
const alertColor = computed(() => (alerts.value.some((a) => a.level === "critical") ? "text-red-400" : "text-amber-400"));
const warnings = computed(() => events.value?.filter((e) => e.type === "Warning").length);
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
  <div class="sticky bottom-0 z-20 bg-zinc-950 border-t border-zinc-800 text-xs pb-[env(safe-area-inset-bottom)]">
    <div
      v-if="panelTab"
      class="h-1 -mt-0.5 cursor-row-resize hover:bg-emerald-600 transition-colors"
      title="Drag to resize"
      @pointerdown="($event.target as HTMLElement).setPointerCapture($event.pointerId)"
      @pointermove="resize"
    />
    <div class="strip gap-1 px-2 sm:px-3 py-1 cursor-pointer" :title="panelTab ? 'Collapse' : 'Expand'" @click="panelTab = panelTab ? null : 'alerts'">
      <button v-for="t in tabs" :key="t" :title="TITLES[t]" class="tab" :class="{ 'tab-on': panelTab === t }" @click.stop="panelTab = panelTab === t ? null : t">
        <component :is="ICONS[t]" :size="14" />
        <span v-if="t === 'alerts' && alerts.length" :class="alertColor">{{ alerts.length }}</span>
        <span v-if="t === 'health' && services.length" :class="healthy === services.length ? 'text-emerald-500' : 'text-red-400'">{{ healthy }}/{{ services.length }}</span>
        <span v-if="t === 'events' && warnings" class="text-amber-400" title="Warning events">{{ warnings }}</span>
        <span v-if="t === 'security' && security?.totalBanned" class="text-red-300" title="Addresses banned now">{{ security.totalBanned }}</span>
      </button>
      <SystemPanel class="ml-auto pl-3" />
      <component :is="panelTab ? ChevronDown : ChevronUp" :size="14" class="text-zinc-500 ml-2" />
    </div>
    <div v-show="panelTab" class="border-t border-zinc-800/50" :style="{ height: height + 'px' }">
      <ExecTerminal v-if="terminalStarted" v-show="panelTab === 'terminal'" class="px-3 py-2" path="/ws/node" />
      <div v-if="panelTab !== 'terminal'" class="h-full overflow-auto px-3 py-2">
        <AlertsPanel v-if="panelTab === 'alerts'" />
        <HealthPanel v-else-if="panelTab === 'health'" :services="services" />
        <NodePanel v-else-if="panelTab === 'node'" />
        <SecurityTabs v-else-if="panelTab === 'security'" />
        <EventsPanel v-else-if="panelTab === 'events'" />
        <LogSearch v-else-if="panelTab === 'logs'" />
        <DiskPanel v-else-if="panelTab === 'disk'" />
        <StealPanel v-else-if="panelTab === 'steal'" />
      </div>
    </div>
  </div>
</template>
