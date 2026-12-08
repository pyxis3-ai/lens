<script setup lang="ts">
import { RefreshCw, ArrowUpDown, RotateCw, Keyboard, Undo2, Play, Ban, ArrowDownToLine, ExternalLink, List, TriangleAlert } from "@lucide/vue";
import { ref, computed, watch } from "vue";
import {
  pods,
  lists,
  loadKind,
  refresh,
  shown,
  faulty,
  findings,
  namespaceFilter,
  searchFilter,
  faultsOnly,
  activeTab,
  clusters,
  clusterName,
  setCluster,
  llmEndpoints,
  postJson,
  restartAll,
  actOn,
  LIST_NAMES,
} from "../lib/ws";
import { act, ask, notify } from "../lib/ui";
import { KIND_TABS, POD_FAULT, customTab } from "../lib/kinds";
import PodsPanel from "./PodsPanel.vue";
import LLMPanel from "./LLMPanel.vue";
import ResourceTable from "./ResourceTable.vue";
import XrayPanel from "./XrayPanel.vue";
import ScanPanel from "./ScanPanel.vue";
import Failed from "./Failed.vue";

const FIXED_TABS = ["llm", "pods", ...KIND_TABS.map((t) => t.tab), "xray", "scan"];
const RESTARTABLE = ["deployment", "statefulset", "daemonset"];
const SCALABLE = ["deployment", "statefulset"];

const open = computed(() => KIND_TABS.find((t) => t.tab === activeTab.value) ?? (FIXED_TABS.includes(activeTab.value) ? null : customTab(activeTab.value)));
const tabs = computed(() => (FIXED_TABS.includes(activeTab.value) ? FIXED_TABS : [...FIXED_TABS, activeTab.value]));
const rowsOf = (t: { kind: string; fault?: (row: any) => boolean }) => shown(lists[t.kind] ?? [], t.fault);
const shownPods = computed(() => shown(pods.value, POD_FAULT));
watch(open, (t) => t && loadKind(t.kind), { immediate: true });

function count(tab: string) {
  if (tab === "llm") return llmEndpoints.value.length;
  if (tab === "pods") return shownPods.value.length;
  const t = KIND_TABS.find((k) => k.tab === tab);
  return t && lists[t.kind] ? rowsOf(t).length : "";
}

async function scale(kind: string, row: any) {
  const answer = await ask(`Scale ${row.namespace}/${row.name} to how many replicas?`);
  if (answer === null) return;
  const replicas = Number(answer);
  if (answer.trim() === "" || !Number.isInteger(replicas) || replicas < 0) return notify(`"${answer}" is not a number of replicas`);
  if (await act(`Scaling ${row.namespace}/${row.name} to ${replicas}`, () => postJson("/api/workload/scale", { kind, namespace: row.namespace, name: row.name, replicas })))
    setTimeout(() => loadKind(kind), 2000);
}

async function forward(row: any) {
  if (!row.forwardable.length) return notify(`${row.name} has no TCP port`);
  const port = row.forwardable.length === 1 ? String(row.forwardable[0]) : await ask(`Open which port of ${row.name}: ${row.forwardable.join(", ")}?`);
  if (port) window.open(`/forward/${clusterName.value}/service/${row.namespace}/${row.name}/${Number(port)}/`, "_blank", "noopener");
}

const rollback = (row: any) => actOn(`Roll the deployment ${row.owner} back to revision ${row.revision}, kept in`, "Rolling back to", "/api/replicaset/rollback", "replicaset", row);
const trigger = (row: any) => actOn("Start a run now of", "Starting a run of", "/api/cronjob/trigger", "cronjob", row);
const cordon = (row: any, on: boolean) => actOn(on ? "Stop new pods from landing on" : "Let pods land again on", on ? "Cordoning" : "Uncordoning", "/api/node/cordon", "node", row, { on });
const drain = (row: any) => actOn("Cordon and evict every pod that can move (on a single server they wait until it is uncordoned) from", "Draining", "/api/node/drain", "node", row);

function cycleTab(dir: number) {
  const idx = tabs.value.indexOf(activeTab.value);
  activeTab.value = tabs.value[(idx + dir + tabs.value.length) % tabs.value.length];
}

const searchEl = ref<HTMLInputElement | null>(null);
const allNamespaces = computed(() => [...new Set<string>([...pods.value.map((p) => p.namespace), ...(lists.namespace ?? []).map((n) => n.name)])].sort());
function unhealthy(tab: string) {
  if (tab === "llm") return llmEndpoints.value.filter((e) => e.status !== "ok").length;
  if (tab === "pods") return faulty(pods.value, (p) => POD_FAULT(p) || (p.status !== "Succeeded" && p.restarts > 0)).length;
  if (tab === "scan") return faulty(findings.value ?? [], (f) => f.level === "error").length;
  const t = KIND_TABS.find((k) => k.tab === tab);
  return t ? faulty(lists[t.kind] ?? [], t.fault).length : 0;
}

defineExpose({ cycleTab, focusSearch: () => searchEl.value?.focus() });
</script>

<template>
  <div>
    <div class="flex flex-col sm:flex-row sm:items-center gap-1 mb-2">
      <div class="strip gap-1 sm:flex-1 min-w-0">
        <button v-for="t in tabs" :key="t" @click="activeTab = t" :class="{ 'tab-on': activeTab === t }" class="tab">
          {{ t }}<span class="tab-count">{{ count(t) }}</span
          ><span v-if="unhealthy(t)" class="text-amber-300 ml-0.5" :title="t === 'pods' ? 'Pods that are not ready or have restarted' : t === 'scan' ? 'Errors the scan found' : 'Not healthy'">{{
            unhealthy(t)
          }}</span>
        </button>
      </div>
      <div class="flex items-center gap-1">
        <select v-if="clusters.length > 1" :value="clusterName" class="field max-w-28" title="Cluster" @change="setCluster(($event.target as HTMLSelectElement).value)">
          <option v-for="c in clusters" :key="c" :value="c">{{ c }}</option>
        </select>
        <select v-model="namespaceFilter" class="field max-w-28" title="Namespace">
          <option value="">all ns</option>
          <option v-for="ns in allNamespaces" :key="ns" :value="ns">{{ ns }}</option>
        </select>
        <input
          ref="searchEl"
          v-model="searchFilter"
          type="search"
          placeholder="Search, !not, -l label=x, -f fuzzy"
          title="Filters every list (⌘K or /). Plain text is a pattern on name and namespace · !text keeps what does not match · -l app=web,tier!=db filters by labels · -f text finds the letters in order"
          class="field placeholder:text-zinc-600 flex-1 min-w-0 sm:flex-none sm:w-56"
          @keydown.escape="searchEl?.blur()"
        />
        <button class="tab" :class="{ 'tab-on': faultsOnly }" title="Show only what is not healthy" @click="faultsOnly = !faultsOnly"><TriangleAlert :size="13" /></button>
        <span
          class="text-zinc-600"
          title="⌘K or / search · [ ] previous / next kind · j k move in pods · Enter open logs, shell and describe · e shell · d describe · space select · c copy name · n copy namespace · x containers · r refresh · ` bottom panel"
          ><Keyboard :size="14"
        /></span>
        <button @click="refresh" class="icon-btn" title="Refresh (r)"><RefreshCw :size="13" /></button>
      </div>
    </div>

    <Failed :of="['clusters', ...LIST_NAMES, ...(open && !LIST_NAMES.includes(open.what) ? [open.what] : [])]" />
    <LLMPanel v-if="activeTab === 'llm'" />
    <PodsPanel v-else-if="activeTab === 'pods'" :pods="shownPods" />
    <XrayPanel v-else-if="activeTab === 'xray'" />
    <ScanPanel v-else-if="activeTab === 'scan'" />
    <ResourceTable v-else-if="open" :key="open.tab" :rows="rowsOf(open)" :cols="open.cols" :kind="open.kind" :read-only="open.readOnly">
      <template #bulk="{ rows }">
        <button v-if="RESTARTABLE.includes(open.kind)" class="tab hover:text-amber-400" @click="restartAll(open.kind, rows)"><RotateCw :size="12" /> restart</button>
      </template>
      <template #actions="{ row }">
        <button v-if="SCALABLE.includes(open.kind)" class="text-zinc-600 hover:text-blue-400 mr-1" title="Scale" @click="scale(open.kind, row)"><ArrowUpDown :size="12" /></button>
        <button v-if="RESTARTABLE.includes(open.kind)" class="text-zinc-600 hover:text-amber-400" title="Restart" @click="restartAll(open.kind, [row])"><RotateCw :size="12" /></button>
        <button v-if="open.kind === 'replicaset' && row.owner" class="text-zinc-600 hover:text-amber-400" title="Roll its deployment back to this version" @click="rollback(row)">
          <Undo2 :size="12" />
        </button>
        <button v-if="open.kind === 'cronjob'" class="text-zinc-600 hover:text-emerald-400" title="Start a run now" @click="trigger(row)"><Play :size="12" /></button>
        <button v-if="open.kind === 'service'" class="text-zinc-600 hover:text-blue-400" title="Open one of its ports in the browser" @click="forward(row)"><ExternalLink :size="12" /></button>
        <button v-if="open.kind === 'crd'" class="text-zinc-600 hover:text-blue-400" title="List its objects" @click="activeTab = row.name"><List :size="12" /></button>
        <template v-if="open.kind === 'node'">
          <button
            class="text-zinc-600 hover:text-amber-400 mr-1"
            :title="row.unschedulable ? 'Uncordon: let pods land here again' : 'Cordon: stop new pods from landing here'"
            @click="cordon(row, !row.unschedulable)"
          >
            <Ban :size="12" />
          </button>
          <button class="text-zinc-600 hover:text-red-400" title="Drain: cordon and evict its pods" @click="drain(row)"><ArrowDownToLine :size="12" /></button>
        </template>
      </template>
    </ResourceTable>
  </div>
</template>
