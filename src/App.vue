<script setup lang="ts">
import { onMounted, onUnmounted, ref, computed, watch, nextTick } from "vue";
import { connect, system, pods, security, services, nginxStats, activeAlerts, connected, loadAttacks, loadEvents, loadResources, loadThresholds, loadLLM, namespaceFilter } from "./lib/ws";
import SystemPanel from "./components/SystemPanel.vue";
import SecurityPanel from "./components/SecurityPanel.vue";
import EventsPanel from "./components/EventsPanel.vue";
import HealthPanel from "./components/HealthPanel.vue";
import NginxPanel from "./components/NginxPanel.vue";
import AttackLog from "./components/AttackLog.vue";
import SSHPanel from "./components/SSHPanel.vue";
import AlertBar from "./components/AlertBar.vue";
import ResourcesPanel from "./components/ResourcesPanel.vue";
import NodeBar from "./components/NodeBar.vue";

type Section = "resources" | "security" | "events";
const SECTIONS: Section[] = ["resources", "security", "events"];

const selectedSection = ref<Section>("resources");
const focusedPodIndex = ref(-1);

type SecurityView = "fail2ban" | "traffic" | "attacks" | "ssh";
const SECURITY_VIEWS: SecurityView[] = ["fail2ban", "traffic", "attacks", "ssh"];
const securityView = ref<SecurityView>("fail2ban");

const resourcesRef = ref<any>(null);
const eventsRef = ref<any>(null);

const allNamespaces = computed(() => [...new Set(pods.value.map((p) => p.namespace))].sort());
const podCount = computed(() => pods.value.length);
const runningCount = computed(() => pods.value.filter((p) => p.status === "Running" && p.ready).length);
const issueCount = computed(() => pods.value.filter((p) => p.status !== "Running" || !p.ready || p.restarts > 0).length);
const totalBanned = computed(() => security.value?.totalBanned || 0);

async function findPod() {
  selectedSection.value = "resources";
  await nextTick();
  resourcesRef.value?.focusPodFilter();
}

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === "k") {
    e.preventDefault();
    findPod();
    return;
  }

  const tag = (e.target as HTMLElement).tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  if ((e.target as HTMLElement).closest(".xterm")) return;

  if (e.key === "/") {
    e.preventDefault();
    findPod();
    return;
  }

  const tabNum = parseInt(e.key);
  if (tabNum >= 1 && tabNum <= 3) {
    selectedSection.value = SECTIONS[tabNum - 1];
    focusedPodIndex.value = -1;
    return;
  }

  if (selectedSection.value === "resources" && resourcesRef.value?.isPodsActive?.()) {
    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      if (focusedPodIndex.value < 0) focusedPodIndex.value = 0;
      else focusedPodIndex.value = Math.min(focusedPodIndex.value + 1, pods.value.length - 1);
      return;
    }
    if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      focusedPodIndex.value = Math.max(focusedPodIndex.value - 1, 0);
      return;
    }
    if (e.key === "Enter" && focusedPodIndex.value >= 0) {
      const pod = pods.value[focusedPodIndex.value];
      if (pod) resourcesRef.value?.selectPodByKey?.(`${pod.namespace}/${pod.name}`);
      return;
    }
  }

  if (e.key === "[" || e.key === "]") {
    const dir = e.key === "]" ? 1 : -1;
    if (selectedSection.value === "security") {
      const idx = SECURITY_VIEWS.indexOf(securityView.value);
      securityView.value = SECURITY_VIEWS[(idx + dir + SECURITY_VIEWS.length) % SECURITY_VIEWS.length];
    } else if (selectedSection.value === "resources" && resourcesRef.value?.cycleTab) {
      resourcesRef.value.cycleTab(dir);
    } else if (selectedSection.value === "events" && eventsRef.value?.cycleTab) {
      eventsRef.value.cycleTab(dir);
    }
    return;
  }

  if (e.key === "r") {
    if (selectedSection.value === "security") loadAttacks();
    if (selectedSection.value === "events") loadEvents();
    if (selectedSection.value === "resources") loadResources();
    return;
  }
}

watch(selectedSection, (section) => {
  if (section === "security") loadAttacks();
  if (section === "events") loadEvents();
  if (section === "resources") loadResources();
});

let refreshInterval: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  connect();
  loadResources();
  loadThresholds();
  loadLLM();
  document.addEventListener("keydown", onKeydown);
  refreshInterval = setInterval(() => {
    if (selectedSection.value === "security") loadAttacks();
    if (selectedSection.value === "events") loadEvents();
    if (selectedSection.value === "resources") {
      loadResources();
      loadLLM();
    }
  }, 30000);
});

onUnmounted(() => {
  document.removeEventListener("keydown", onKeydown);
  if (refreshInterval) clearInterval(refreshInterval);
});
</script>

<template>
  <div class="min-h-screen bg-zinc-950 text-zinc-100">
    <div class="p-2 sm:p-3 space-y-2">
      <AlertBar :alerts="activeAlerts" />
      <SystemPanel :data="system" />
      <NodeBar />
      <HealthPanel :services="services" />

      <div class="flex items-center gap-1 border-b border-zinc-800 pb-1.5 pt-1">
        <nav class="flex gap-0.5">
          <button
            v-for="t in SECTIONS"
            :key="t"
            @click="selectedSection = t"
            :class="selectedSection === t ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:bg-zinc-800'"
            class="px-2 sm:px-3 py-0.5 text-xs uppercase tracking-wider transition-colors rounded-sm"
          >
            {{ t }}
            <template v-if="t === 'resources'">
              <span class="opacity-60 ml-1">{{ runningCount }}/{{ podCount }}</span
              ><span v-if="issueCount" class="text-amber-300 ml-0.5">{{ issueCount }}</span>
            </template>
            <template v-else-if="t === 'security'">
              <span v-if="totalBanned" class="text-red-300 ml-1">{{ totalBanned }}</span>
            </template>
          </button>
        </nav>
        <select v-model="namespaceFilter" class="bg-zinc-800 border border-zinc-700 text-zinc-400 text-xs rounded px-1.5 py-0.5 ml-2 max-w-28">
          <option value="">all ns</option>
          <option v-for="ns in allNamespaces" :key="ns" :value="ns">{{ ns }}</option>
        </select>
        <div class="flex items-center gap-2 ml-auto">
          <span class="text-zinc-700 text-xs hidden sm:inline">1-3:tabs [/]:sub r:refresh j/k:nav /:find</span>
          <span :class="connected ? 'text-emerald-400' : 'text-red-400'" class="text-xs" :title="connected ? 'Live' : 'Reconnecting'">{{ connected ? "●" : "○" }}</span>
        </div>
      </div>

      <ResourcesPanel v-if="selectedSection === 'resources'" ref="resourcesRef" :focusedPodIndex="focusedPodIndex" />

      <template v-else-if="selectedSection === 'security'">
        <div class="flex items-center gap-1 mb-2">
          <button
            v-for="t in SECURITY_VIEWS"
            :key="t"
            @click="securityView = t"
            :class="securityView === t ? 'bg-zinc-700 text-zinc-200' : 'text-zinc-500 hover:bg-zinc-800'"
            class="px-2 py-0.5 text-xs rounded transition-colors"
          >
            {{ t }}
          </button>
          <button @click="loadAttacks" class="text-xs text-zinc-600 hover:text-zinc-400 ml-auto">↻</button>
        </div>
        <SecurityPanel v-if="securityView === 'fail2ban'" :data="security" />
        <NginxPanel v-else-if="securityView === 'traffic'" :data="nginxStats" />
        <AttackLog v-else-if="securityView === 'attacks'" />
        <SSHPanel v-else-if="securityView === 'ssh'" />
      </template>

      <EventsPanel v-else-if="selectedSection === 'events'" ref="eventsRef" />
    </div>
  </div>
</template>
