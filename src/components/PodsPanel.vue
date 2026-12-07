<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from "vue";
import type { Pod } from "../lib/types";
import { timeAgo, formatBytes, podSymbol, podColor } from "../lib/formatters";
import { postJson, openPod, panelTab } from "../lib/ws";

const props = defineProps<{ pods: Pod[] }>();
const focused = ref(-1);
const expandedPod = ref<string | null>(null);
const sortField = ref<"namespace" | "cpu" | "memory" | "restarts" | "name">("namespace");
const sortDesc = ref(false);

function toggleSort(field: typeof sortField.value) {
  if (sortField.value === field) sortDesc.value = !sortDesc.value;
  else {
    sortField.value = field;
    sortDesc.value = true;
  }
}

async function deletePod(pod: Pod) {
  if (!confirm(`Delete ${pod.namespace}/${pod.name}?`)) return;
  await postJson("/api/pod/delete", { namespace: pod.namespace, name: pod.name });
}

async function restartDeploy(pod: Pod) {
  let deployName = pod.ownerKind === "ReplicaSet" ? pod.ownerName.replace(/-[a-f0-9]+$/, "") : pod.ownerName || pod.name.replace(/-[a-z0-9]+-[a-z0-9]+$/, "").replace(/-[a-z0-9]+$/, "");
  if (!deployName) {
    alert("Cannot determine deployment name");
    return;
  }
  if (!confirm(`Restart deployment ${pod.namespace}/${deployName}?`)) return;
  await postJson("/api/deployment/restart", { namespace: pod.namespace, name: deployName });
}

function cpuNum(cpu: string | null): number {
  if (!cpu) return 0;
  return cpu.endsWith("m") ? parseFloat(cpu) : parseFloat(cpu) * 1000;
}

function podKey(pod: Pod) {
  return `${pod.namespace}/${pod.name}`;
}

const isOpen = (pod: Pod) => openPod.value?.namespace === pod.namespace && openPod.value.name === pod.name;

function selectRow(pod: Pod) {
  openPod.value = { namespace: pod.namespace, name: pod.name, containers: pod.containers.map((c) => c.name) };
  if (panelTab.value !== "shell") panelTab.value = "logs";
}

function pctOfReq(pod: Pod, type: "cpu" | "mem"): string {
  if (type === "cpu") {
    const used = cpuNum(pod.cpu);
    const req = pod.containers.reduce((s, c) => s + cpuNum(c.requests.cpu), 0);
    return req > 0 ? `${Math.round((used / req) * 100)}` : "-";
  }
  const used = pod.memory || 0;
  const req = pod.containers.reduce((s, c) => s + (c.requests.memory || 0), 0);
  return req > 0 ? `${Math.round((used / req) * 100)}` : "-";
}

function pctColor(val: string): string {
  const n = parseInt(val);
  if (isNaN(n)) return "text-zinc-600";
  if (n > 90) return "text-red-400";
  if (n > 70) return "text-amber-400";
  return "text-zinc-500";
}

function cpuDisplay(pod: Pod): string {
  if (pod.cpu !== null) return pod.cpu;
  const totalReq = pod.containers.reduce((s, c) => s + cpuNum(c.requests.cpu), 0);
  return totalReq > 0 ? `~${totalReq.toFixed(0)}m` : "-";
}

function memDisplay(pod: Pod): string {
  if (pod.memory !== null && pod.memory > 0) return formatBytes(pod.memory);
  const totalReq = pod.containers.reduce((s, c) => s + (c.requests.memory || 0), 0);
  return totalReq > 0 ? `~${formatBytes(totalReq)}` : "-";
}

const sorted = computed(() => {
  const list = [...props.pods];
  list.sort((a, b) => {
    if (a.status !== "Running" && b.status === "Running") return -1;
    if (a.status === "Running" && b.status !== "Running") return 1;
    let cmp = 0;
    if (sortField.value === "cpu") cmp = cpuNum(a.cpu) - cpuNum(b.cpu);
    else if (sortField.value === "memory") cmp = (a.memory || 0) - (b.memory || 0);
    else if (sortField.value === "restarts") cmp = a.restarts - b.restarts;
    else if (sortField.value === "name") cmp = a.name.localeCompare(b.name);
    else cmp = a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name);
    return sortDesc.value ? -cmp : cmp;
  });
  return list;
});

const colCount = 13;

watch(focused, async (idx) => {
  await nextTick();
  document.querySelectorAll("[data-pod-row]")[idx]?.scrollIntoView({ block: "nearest" });
});

function onKeydown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, .xterm")) return;
  if (e.key === "j" || e.key === "ArrowDown") {
    e.preventDefault();
    focused.value = Math.min(focused.value + 1, sorted.value.length - 1);
    return;
  }
  if (e.key === "k" || e.key === "ArrowUp") {
    e.preventDefault();
    focused.value = Math.max(focused.value - 1, 0);
    return;
  }
  const pod = sorted.value[focused.value];
  if (e.key === "Enter" && pod) return selectRow(pod);
  if (e.key === "x" && pod) {
    const key = podKey(pod);
    expandedPod.value = expandedPod.value === key ? null : key;
    return;
  }
}

onMounted(() => document.addEventListener("keydown", onKeydown));
onUnmounted(() => document.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div>
    <div class="flex items-center gap-3 mb-1">
      <span class="text-xs text-zinc-500">PODS {{ sorted.length }}</span>
      <span v-if="pods.length && !pods[0]?.metricsAvailable" class="text-xs text-amber-500">⚠ no metrics</span>
      <span class="text-zinc-700 text-xs">j/k:nav enter:open x:expand [/]:sub-tab r:refresh</span>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-xs">
        <thead>
          <tr class="text-zinc-600 border-b border-zinc-800 select-none">
            <th class="text-left px-2 py-1 w-4"></th>
            <th class="text-left px-2 py-1 cursor-pointer hover:text-zinc-400" @click="toggleSort('namespace')">NS</th>
            <th class="text-left px-2 py-1 cursor-pointer hover:text-zinc-400" @click="toggleSort('name')">NAME</th>
            <th class="text-center px-2 py-1">RDY</th>
            <th class="text-left px-2 py-1">STATUS</th>
            <th class="text-right px-2 py-1 cursor-pointer hover:text-zinc-400" @click="toggleSort('restarts')">↻</th>
            <th class="text-right px-2 py-1 cursor-pointer hover:text-zinc-400" @click="toggleSort('cpu')">CPU</th>
            <th class="text-right px-2 py-1">%R</th>
            <th class="text-right px-2 py-1 cursor-pointer hover:text-zinc-400" @click="toggleSort('memory')">MEM</th>
            <th class="text-right px-2 py-1">%R</th>
            <th class="text-left px-2 py-1">IP</th>
            <th class="text-right px-2 py-1">AGE</th>
            <th class="text-right px-2 py-1">ACT</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="(pod, idx) in sorted" :key="podKey(pod)">
            <tr
              @click="selectRow(pod)"
              data-pod-row
              class="border-b border-zinc-800/30 cursor-pointer transition-colors"
              :class="[
                isOpen(pod) ? 'bg-emerald-900/20 border-l-2 border-l-emerald-500' : '',
                focused === idx && !isOpen(pod) ? 'bg-zinc-800/30 border-l-2 border-l-zinc-600' : '',
                !isOpen(pod) && focused !== idx ? 'row-hover' : '',
              ]"
            >
              <td class="px-2 py-0.5" :class="podColor(pod.status, pod.ready)">{{ podSymbol(pod.status, pod.ready) }}</td>
              <td class="px-2 py-0.5 text-zinc-500 truncate">{{ pod.namespace }}</td>
              <td class="px-2 py-0.5 text-zinc-300 truncate">
                {{ pod.name }}
                <button v-if="pod.containers.length > 1" @click.stop="expandedPod = expandedPod === podKey(pod) ? null : podKey(pod)" class="ml-1 text-zinc-600 hover:text-zinc-400">
                  {{ expandedPod === podKey(pod) ? "▾" : "▸" }}{{ pod.containers.length }}
                </button>
              </td>
              <td class="px-2 py-0.5 text-center" :class="pod.readyCount === pod.totalCount ? 'text-emerald-400' : 'text-amber-400'">{{ pod.readyCount }}/{{ pod.totalCount }}</td>
              <td class="px-2 py-0.5" :class="podColor(pod.status, pod.ready)">{{ pod.status }}</td>
              <td class="px-2 py-0.5 text-right" :class="pod.restarts > 0 ? 'text-amber-400' : 'text-zinc-600'">{{ pod.restarts }}</td>
              <td class="px-2 py-0.5 text-right" :class="[cpuNum(pod.cpu) > 500 ? 'text-amber-400' : 'text-zinc-500', pod.cpu === null ? 'italic' : '']">{{ cpuDisplay(pod) }}</td>
              <td class="px-2 py-0.5 text-right" :class="pctColor(pctOfReq(pod, 'cpu'))">{{ pctOfReq(pod, "cpu") }}</td>
              <td class="px-2 py-0.5 text-right" :class="[(pod.memory || 0) > 1073741824 ? 'text-amber-400' : 'text-zinc-500', pod.memory === null ? 'italic' : '']">{{ memDisplay(pod) }}</td>
              <td class="px-2 py-0.5 text-right" :class="pctColor(pctOfReq(pod, 'mem'))">{{ pctOfReq(pod, "mem") }}</td>
              <td class="px-2 py-0.5 text-zinc-600">{{ pod.ip }}</td>
              <td class="px-2 py-0.5 text-right text-zinc-600">{{ timeAgo(pod.age) }}</td>
              <td class="px-2 py-0.5 text-right">
                <button @click.stop="deletePod(pod)" class="text-zinc-600 hover:text-red-400 mr-1" title="Delete">✕</button>
                <button @click.stop="restartDeploy(pod)" class="text-zinc-600 hover:text-amber-400" title="Restart">↻</button>
              </td>
            </tr>
            <tr v-if="expandedPod === podKey(pod)" class="bg-zinc-900/30">
              <td :colspan="colCount" class="px-4 py-1">
                <div class="text-xs space-y-0.5">
                  <div v-for="c in pod.containers" :key="c.name" class="flex items-center gap-3">
                    <span :class="c.ready ? 'text-emerald-400' : 'text-red-400'">{{ c.ready ? "●" : "○" }}</span>
                    <span class="text-zinc-400 w-32 truncate">{{ c.name }}</span>
                    <span class="text-zinc-500 w-14 text-right">{{ c.cpu !== null ? `${c.cpu.toFixed(1)}m` : c.requests.cpu || "-" }}</span>
                    <span class="text-zinc-500 w-16 text-right">{{ c.memory !== null ? formatBytes(c.memory) : c.requests.memory ? formatBytes(c.requests.memory) : "-" }}</span>
                    <span class="text-zinc-600 w-6 text-right">↻{{ c.restarts }}</span>
                    <span class="text-zinc-600">{{ c.state }}</span>
                    <span v-if="c.limits.memory" class="text-zinc-700">lim:{{ formatBytes(c.limits.memory) }}</span>
                    <span class="text-zinc-700 truncate">{{ c.image }}</span>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>
