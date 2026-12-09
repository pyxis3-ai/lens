<script setup lang="ts">
import { TriangleAlert, RotateCw, Trash2, ScrollText, Terminal, X, Eraser, FileText, Zap, Cable, ExternalLink } from "@lucide/vue";
import { computed, defineAsyncComponent, ref, watch, nextTick, onMounted, onUnmounted } from "vue";
import type { Pod } from "../lib/types";
import { timeAgo, formatBytes, podSymbol, podColor, cpuMillis } from "../lib/formatters";
import { removeAll, killAll, restartOwners, cluster, clusterName } from "../lib/ws";
import { copy, notify, useMarks } from "../lib/ui";
import Marked from "./Marked.vue";
import LogViewer from "./LogViewer.vue";
import Describe from "./Describe.vue";

const ExecTerminal = defineAsyncComponent(() => import("./ExecTerminal.vue"));
const props = defineProps<{ pods: Pod[] }>();
const focused = ref(-1);
const expandedPod = ref<string | null>(null);
const selectedPod = ref<string | null>(null);
const DRILLS = { logs: [ScrollText, "Logs"], exec: [Terminal, "Shell"], attach: [Cable, "Attach to the container's own process"], describe: [FileText, "Describe and edit"] } as const;
const drillMode = ref<keyof typeof DRILLS>("logs");
const editing = ref(false);
const drillHead = ref<HTMLElement | null>(null);
const execContainer = ref("");
const sortField = ref<"namespace" | "cpu" | "memory" | "restarts" | "name">("namespace");
const sortDesc = ref(false);

function toggleSort(field: typeof sortField.value) {
  sortDesc.value = sortField.value !== field || !sortDesc.value;
  sortField.value = field;
}

function lastStop(pod: Pod) {
  const t = pod.lastTermination;
  if (!pod.restarts || !t) return "";
  const why = t.reason === "Unknown" ? "the server or its container runtime restarted" : `${t.reason}, exit code ${t.exitCode}`;
  return `Last stop ${timeAgo(t.time)} ago: ${why}`;
}

const RUN_BY: Record<string, string> = { ReplicaSet: "deployment", StatefulSet: "statefulset", DaemonSet: "daemonset" };
const owner = (pod: Pod) => {
  const kind = RUN_BY[pod.ownerKind];
  return kind ? [{ kind, namespace: pod.namespace, name: kind === "deployment" ? pod.ownerName.replace(/-[a-z0-9]+$/, "") : pod.ownerName }] : [];
};
const restartOwner = (pod: Pod) => (owner(pod).length ? restartOwners("Restart", owner(pod)) : notify(`${pod.name} is not run by a deployment, statefulset or daemonset`));
function resetRestarts() {
  const owners = new Map(
    props.pods
      .filter((p) => p.restarts)
      .flatMap(owner)
      .map((o) => [`${o.kind}/${o.namespace}/${o.name}`, o]),
  );
  return owners.size
    ? restartOwners("Kubernetes sets a restart count back to zero only when the pod is replaced, and a restarted app on a moving tag such as :latest comes back on the newest build. Restart", [
        ...owners.values(),
      ])
    : notify("No pod that has restarted is run by a deployment, statefulset or daemonset");
}

const podKey = (pod: Pod) => `${pod.namespace}/${pod.name}`;
const expand = (pod: Pod) => (expandedPod.value = expandedPod.value === podKey(pod) ? null : podKey(pod));

function selectRow(pod: Pod) {
  if (selectedPod.value === podKey(pod)) return (selectedPod.value = null);
  selectedPod.value = podKey(pod);
  drillMode.value = "logs";
  execContainer.value = pod.containers[0]?.name || "";
  nextTick(() => document.querySelector("[data-pod-drill]")?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
}

const selected = computed(() => props.pods.find((p) => podKey(p) === selectedPod.value));
const containerNames = computed(() => selected.value?.containers.map((c) => c.name) ?? []);
const socket = (kind: "exec" | "attach") =>
  `/ws/${kind}?namespace=${encodeURIComponent(selected.value!.namespace)}&pod=${encodeURIComponent(selected.value!.name)}&container=${encodeURIComponent(execContainer.value)}&cluster=${encodeURIComponent(cluster.value)}`;

const used = (pod: Pod, of: "cpu" | "memory") => (of === "cpu" ? cpuMillis(pod.cpu) : pod.memory || 0);
const requested = (pod: Pod, of: "cpu" | "memory") => pod.containers.reduce((s, c) => s + (of === "cpu" ? cpuMillis(c.requests.cpu) : c.requests.memory || 0), 0);
const pctOfReq = (pod: Pod, of: "cpu" | "memory") => (requested(pod, of) > 0 ? `${Math.round((used(pod, of) / requested(pod, of)) * 100)}` : "-");
const pctColor = (val: string) => (val === "-" ? "text-zinc-600" : Number(val) > 90 ? "text-red-400" : Number(val) > 70 ? "text-amber-400" : "text-zinc-500");
const cpuDisplay = (pod: Pod) => pod.cpu ?? (requested(pod, "cpu") > 0 ? `~${requested(pod, "cpu").toFixed(0)}m` : "-");
const memDisplay = (pod: Pod) => (pod.memory ? formatBytes(pod.memory) : requested(pod, "memory") > 0 ? `~${formatBytes(requested(pod, "memory"))}` : "-");

const ORDER: Record<typeof sortField.value, (a: Pod, b: Pod) => number> = {
  cpu: (a, b) => used(a, "cpu") - used(b, "cpu"),
  memory: (a, b) => used(a, "memory") - used(b, "memory"),
  restarts: (a, b) => a.restarts - b.restarts,
  name: (a, b) => a.name.localeCompare(b.name),
  namespace: (a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name),
};
const running = (pod: Pod) => Number(pod.status === "Running");
const sorted = computed(() => [...props.pods].sort((a, b) => running(a) - running(b) || ORDER[sortField.value](a, b) * (sortDesc.value ? -1 : 1)));

const colCount = 14;
const marks = useMarks(() => sorted.value, podKey);
const { marked, chosen, all } = marks;
const removeChosen = async () => (await removeAll("pod", chosen.value)) && marks.clear();
const killChosen = async () => (await killAll(chosen.value)) && marks.clear();

watch(focused, async (idx) => {
  await nextTick();
  document.querySelectorAll("[data-pod-row]")[idx]?.scrollIntoView({ block: "nearest" });
});

function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape" && selectedPod.value && !editing.value) {
    selectedPod.value = null;
    e.stopPropagation();
    return;
  }
  if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, .xterm")) return;
  if (["j", "ArrowDown", "k", "ArrowUp"].includes(e.key)) {
    e.preventDefault();
    return (focused.value = e.key === "j" || e.key === "ArrowDown" ? Math.min(focused.value + 1, sorted.value.length - 1) : Math.max(focused.value - 1, 0));
  }
  const pod = sorted.value[focused.value];
  if (e.key === "Enter" && pod) return selectRow(pod);
  if (e.key === "x" && pod) return expand(pod);
  const at = pod ?? selected.value;
  if (e.key === " " && pod) {
    e.preventDefault();
    marks.toggle(pod);
  }
  if (e.key === "c" && at) copy(at.name);
  if (e.key === "n" && at) copy(at.namespace);
  if (e.key === "e" && selectedPod.value) drillMode.value = drillMode.value === "exec" ? "logs" : "exec";
  if (e.key === "d" && selectedPod.value) drillMode.value = "describe";
}

onMounted(() => document.addEventListener("keydown", onKeydown));
onUnmounted(() => document.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div>
    <div v-if="pods.length && !pods[0]?.metricsAvailable" class="text-xs text-amber-500 mb-1"><TriangleAlert :size="12" /> no metrics</div>

    <Marked :count="chosen.length" @clear="marks.clear">
      <button class="tab hover:text-red-400" @click="removeChosen"><Trash2 :size="12" /> delete</button>
      <button class="tab hover:text-red-400" @click="killChosen"><Zap :size="12" /> kill now</button>
    </Marked>
    <div class="overflow-x-auto @container">
      <table class="data">
        <thead>
          <tr class="select-none">
            <th class="w-4"><input v-model="all" type="checkbox" class="accent-emerald-500" title="Select all" /></th>
            <th class="w-4"></th>
            <th class="cursor-pointer hover:text-zinc-400" @click="toggleSort('namespace')">NS</th>
            <th class="cursor-pointer hover:text-zinc-400" @click="toggleSort('name')">NAME</th>
            <th class="text-center">RDY</th>
            <th>STATUS</th>
            <th class="text-right">
              <button v-if="pods.some((p) => p.restarts)" class="icon-btn mr-1" title="Set the restart counts back to zero by restarting what runs every pod that has restarted" @click="resetRestarts">
                <Eraser :size="11" />
              </button>
              <span class="cursor-pointer hover:text-zinc-400" title="Restarts" @click="toggleSort('restarts')"><RotateCw :size="11" /></span>
            </th>
            <th class="text-right cursor-pointer hover:text-zinc-400" @click="toggleSort('cpu')">CPU</th>
            <th class="text-right">%R</th>
            <th class="text-right cursor-pointer hover:text-zinc-400" @click="toggleSort('memory')">MEM</th>
            <th class="text-right">%R</th>
            <th>IP</th>
            <th class="text-right">AGE</th>
            <th class="text-right sticky right-0 bg-zinc-950">ACT</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="(pod, idx) in sorted" :key="podKey(pod)">
            <tr
              @click="selectRow(pod)"
              data-pod-row
              class="cursor-pointer transition-colors"
              :class="selectedPod === podKey(pod) ? 'bg-emerald-900/20 border-l-2 border-l-emerald-500' : focused === idx ? 'bg-zinc-800/30 border-l-2 border-l-zinc-600' : 'row-hover'"
            >
              <td @click.stop><input type="checkbox" class="accent-emerald-500" :checked="marked.has(podKey(pod))" @change="marks.toggle(pod)" /></td>
              <td :class="podColor(pod.status, pod.ready)">{{ podSymbol(pod.status, pod.ready) }}</td>
              <td class="text-zinc-500 truncate">{{ pod.namespace }}</td>
              <td class="text-zinc-300 truncate">
                {{ pod.name }}
                <button v-if="pod.containers.length > 1" @click.stop="expand(pod)" class="ml-1 icon-btn">{{ expandedPod === podKey(pod) ? "▾" : "▸" }}{{ pod.containers.length }}</button>
              </td>
              <td class="text-center" :class="pod.readyCount === pod.totalCount ? 'text-emerald-400' : 'text-amber-400'">{{ pod.readyCount }}/{{ pod.totalCount }}</td>
              <td :class="podColor(pod.status, pod.ready)">{{ pod.reason || pod.status }}</td>
              <td class="text-right" :class="pod.restarts > 0 ? 'text-amber-400' : 'text-zinc-600'" :title="lastStop(pod)">{{ pod.restarts }}</td>
              <td class="text-right" :class="[cpuMillis(pod.cpu) > 500 ? 'text-amber-400' : 'text-zinc-500', pod.cpu === null ? 'italic' : '']">{{ cpuDisplay(pod) }}</td>
              <td class="text-right" :class="pctColor(pctOfReq(pod, 'cpu'))">{{ pctOfReq(pod, "cpu") }}</td>
              <td class="text-right" :class="[(pod.memory || 0) > 1073741824 ? 'text-amber-400' : 'text-zinc-500', pod.memory === null ? 'italic' : '']">{{ memDisplay(pod) }}</td>
              <td class="text-right" :class="pctColor(pctOfReq(pod, 'memory'))">{{ pctOfReq(pod, "memory") }}</td>
              <td class="text-zinc-600">{{ pod.ip }}</td>
              <td class="text-right text-zinc-600">{{ timeAgo(pod.age) }}</td>
              <td class="text-right sticky right-0 bg-zinc-950">
                <button @click.stop="removeAll('pod', [pod])" class="text-zinc-600 hover:text-red-400 mr-1" title="Delete"><Trash2 :size="12" /></button>
                <button @click.stop="killAll([pod])" class="text-zinc-600 hover:text-red-400 mr-1" title="Kill now, without waiting for a clean stop"><Zap :size="12" /></button>
                <button @click.stop="restartOwner(pod)" class="text-zinc-600 hover:text-amber-400" title="Restart what runs it"><RotateCw :size="12" /></button>
              </td>
            </tr>
            <tr v-if="expandedPod === podKey(pod)" class="bg-zinc-900/30">
              <td :colspan="colCount" class="p-0">
                <div class="sticky left-0 w-[100cqw] px-4 py-1 text-xs space-y-0.5">
                  <div v-for="c in pod.containers" :key="c.name" class="strip gap-3">
                    <span :class="c.ready ? 'text-emerald-400' : 'text-red-400'">{{ c.ready ? "●" : "○" }}</span>
                    <span class="text-zinc-400 w-32 truncate">{{ c.name }}</span>
                    <span class="text-zinc-500 w-14 text-right">{{ c.cpu !== null ? `${c.cpu.toFixed(1)}m` : c.requests.cpu || "-" }}</span>
                    <span class="text-zinc-500 w-16 text-right">{{ c.memory !== null ? formatBytes(c.memory) : c.requests.memory ? formatBytes(c.requests.memory) : "-" }}</span>
                    <span class="text-zinc-600 w-6 text-right"><RotateCw :size="10" />{{ c.restarts }}</span>
                    <span class="text-zinc-600">{{ c.state }}</span>
                    <span v-if="c.limits.memory" class="text-zinc-700">lim:{{ formatBytes(c.limits.memory) }}</span>
                    <span class="text-zinc-700 truncate">{{ c.image }}</span>
                  </div>
                </div>
              </td>
            </tr>
            <tr v-if="selectedPod === podKey(pod)" data-pod-drill class="bg-emerald-900/10">
              <td :colspan="colCount" class="p-0">
                <div class="sticky left-0 w-[100cqw]">
                  <div class="drill-head">
                    <div class="flex gap-0.5">
                      <button v-for="([icon, title], mode) in DRILLS" :key="mode" @click.stop="drillMode = mode" :class="{ 'tab-on': drillMode === mode }" class="tab" :title="title">
                        <component :is="icon" :size="13" />
                      </button>
                    </div>
                    <select v-if="(drillMode === 'exec' || drillMode === 'attach') && containerNames.length > 1" v-model="execContainer" @click.stop class="field">
                      <option v-for="c in containerNames" :key="c" :value="c">{{ c }}</option>
                    </select>
                    <a
                      v-for="port in pod.ports"
                      :key="port"
                      class="tab"
                      target="_blank"
                      rel="noopener"
                      title="Open this port in the browser"
                      :href="`/forward/${clusterName}/pod/${pod.namespace}/${pod.name}/${port}/`"
                      @click.stop
                      ><ExternalLink :size="12" /> {{ port }}</a
                    >
                    <div :ref="(el) => (drillHead = el as HTMLElement)" class="flex items-center gap-2 ml-auto" />
                    <span class="text-zinc-600 text-xs">e:shell d:describe c:copy name n:namespace esc</span>
                    <button @click.stop="selectedPod = null" class="text-zinc-500 hover:text-zinc-300 ml-1" title="Close"><X :size="13" /></button>
                  </div>
                  <Describe v-if="drillMode === 'describe'" v-model:editing="editing" kind="pod" :namespace="pod.namespace" :name="pod.name" :head="drillHead" @gone="selectedPod = null" />
                  <div v-else class="overflow-auto max-h-96">
                    <LogViewer v-if="drillMode === 'logs'" :namespace="pod.namespace" :pod="pod.name" :containers="containerNames" />
                    <ExecTerminal v-else-if="execContainer" :path="socket(drillMode)" />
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
