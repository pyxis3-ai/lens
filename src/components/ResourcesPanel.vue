<script setup lang="ts">
import { RefreshCw, ArrowUpDown, RotateCw, Keyboard } from "@lucide/vue";
import { ref, computed } from "vue";
import {
  pods,
  deployments,
  statefulsets,
  pvcs,
  ingresses,
  k8sServices,
  daemonsets,
  replicasets,
  cronjobs,
  jobs,
  configmaps,
  secrets,
  loadResources,
  shown,
  namespaceFilter,
  searchFilter,
  llmEndpoints,
  postJson,
  RESOURCE_NAMES,
} from "../lib/ws";
import { act, approve, ask, notify } from "../lib/ui";
import { timeAgo } from "../lib/formatters";
import type { ResourceCol } from "../lib/types";
import PodsPanel from "./PodsPanel.vue";
import LLMPanel from "./LLMPanel.vue";
import ResourceTable from "./ResourceTable.vue";
import Failed from "./Failed.vue";

type ResourceType = "llm" | "pods" | "deploy" | "sts" | "ds" | "rs" | "svc" | "cm" | "sec" | "pvc" | "ing" | "cj" | "job";
const active = ref<ResourceType>("pods");

async function scale(ns: string, name: string) {
  const answer = await ask(`Scale ${ns}/${name} to how many replicas?`);
  if (answer === null) return;
  const replicas = Number(answer);
  if (answer.trim() === "" || !Number.isInteger(replicas) || replicas < 0) return notify(`"${answer}" is not a number of replicas`);
  if (await act(`Scaling ${ns}/${name} to ${replicas}`, () => postJson("/api/deployment/scale", { namespace: ns, name, replicas }))) setTimeout(loadResources, 2000);
}

async function restart(ns: string, name: string) {
  if (await approve(`Restart ${ns}/${name}?`)) await act(`Restarting ${ns}/${name}`, () => postJson("/api/deployment/restart", { namespace: ns, name }));
}

const filtered = computed(() => ({
  pods: shown(pods.value),
  deploy: shown(deployments.value),
  sts: shown(statefulsets.value),
  ds: shown(daemonsets.value),
  rs: shown(replicasets.value),
  svc: shown(k8sServices.value),
  cm: shown(configmaps.value),
  sec: shown(secrets.value),
  pvc: shown(pvcs.value),
  ing: shown(ingresses.value),
  cj: shown(cronjobs.value),
  job: shown(jobs.value),
}));

const ns: ResourceCol = { h: "NS", cls: "text-zinc-500", val: (r) => r.namespace };
const nm: ResourceCol = { h: "NAME", cls: "text-zinc-300", val: (r) => r.name };
const ready: ResourceCol = {
  h: "READY",
  r: true,
  cls: (r) => (!r.replicas ? "text-zinc-600" : r.ready === r.replicas ? "text-emerald-400" : "text-amber-400"),
  val: (r) => `${r.ready}/${r.replicas}`,
};
const age: ResourceCol = { h: "AGE", r: true, cls: "text-zinc-600", val: (r) => timeAgo(r.age) };
const img: ResourceCol = { h: "IMAGE", cls: "text-zinc-600 max-w-48 truncate", val: (r) => r.image };

const cols: Record<string, ResourceCol[]> = {
  deploy: [ns, nm, ready, { h: "UP-TO-DATE", r: true, val: (r) => r.upToDate }, { h: "AVAILABLE", r: true, val: (r) => r.available }, age, img],
  sts: [ns, nm, ready, age, img],
  ds: [
    ns,
    nm,
    { h: "DESIRED", r: true, val: (r) => r.desired },
    { h: "READY", r: true, cls: (r) => (r.ready === r.desired ? "text-emerald-400" : "text-amber-400"), val: (r) => r.ready },
    { h: "UP-TO-DATE", r: true, val: (r) => r.upToDate },
    { h: "AVAILABLE", r: true, val: (r) => r.available },
    age,
    img,
  ],
  rs: [
    ns,
    nm,
    { h: "DESIRED", r: true, val: (r) => r.desired },
    { h: "READY", r: true, cls: (r) => (r.ready === r.desired ? "text-emerald-400" : "text-amber-400"), val: (r) => r.ready },
    { h: "AVAILABLE", r: true, val: (r) => r.available },
    { h: "OWNER", cls: "text-zinc-600", val: (r) => r.owner },
    age,
  ],
  svc: [
    ns,
    nm,
    { h: "TYPE", val: (r) => r.type },
    { h: "CLUSTER-IP", cls: "text-zinc-500", val: (r) => r.clusterIP },
    { h: "EXTERNAL-IP", cls: "text-zinc-500", val: (r) => r.externalIP || "-" },
    { h: "PORT(S)", cls: "text-zinc-400 max-w-48 truncate", val: (r) => r.ports },
    age,
  ],
  cm: [ns, nm, { h: "KEYS", r: true, val: (r) => r.keys }, age],
  sec: [ns, nm, { h: "TYPE", cls: "text-zinc-500", val: (r) => r.type }, { h: "KEYS", r: true, val: (r) => r.keys }, age],
  pvc: [
    ns,
    nm,
    { h: "STATUS", cls: (r) => (r.status === "Bound" ? "text-emerald-400" : "text-amber-400"), val: (r) => r.status },
    { h: "VOLUME", cls: "text-zinc-600 max-w-32 truncate", val: (r) => r.volume },
    { h: "CAPACITY", r: true, val: (r) => r.capacity },
    { h: "ACCESS", cls: "text-zinc-600", val: (r) => r.accessModes?.join(", ") },
    { h: "CLASS", cls: "text-zinc-600", val: (r) => r.storageClass },
    age,
  ],
  ing: [
    ns,
    nm,
    { h: "CLASS", cls: "text-zinc-500", val: (r) => r.class },
    { h: "HOSTS", cls: "text-zinc-400 max-w-48 truncate", val: (r) => r.hosts.join(", ") },
    { h: "ADDRESS", cls: "text-zinc-500", val: (r) => r.address || "-" },
    { h: "TLS", cls: (r) => (r.tls ? "text-emerald-400" : "text-zinc-600"), val: (r) => (r.tls ? "🔒" : "-") },
    age,
  ],
  cj: [
    ns,
    nm,
    { h: "SCHEDULE", val: (r) => r.schedule },
    { h: "SUSPEND", cls: (r) => (r.suspend ? "text-amber-400" : "text-zinc-600"), val: (r) => r.suspend },
    { h: "ACTIVE", r: true, val: (r) => r.active },
    { h: "LAST", r: true, cls: "text-zinc-600", val: (r) => (r.lastSchedule ? timeAgo(r.lastSchedule) : "-") },
    age,
  ],
  job: [
    ns,
    nm,
    { h: "COMPLETIONS", r: true, val: (r) => r.completions },
    { h: "STATUS", cls: (r) => (r.status === "Complete" ? "text-emerald-400" : r.status === "Failed" ? "text-red-400" : "text-amber-400"), val: (r) => r.status },
    { h: "DURATION", r: true, cls: "text-zinc-600", val: (r) => (r.duration !== null ? r.duration + "s" : "-") },
    age,
  ],
};

const kinds: Record<string, string> = {
  deploy: "deployment",
  sts: "statefulset",
  ds: "daemonset",
  svc: "service",
  cm: "configmap",
  sec: "secret",
  pvc: "pvc",
  ing: "ingress",
  cj: "cronjob",
  job: "job",
};

function cycleTab(dir: number) {
  const idx = RESOURCE_TYPES.indexOf(active.value);
  active.value = RESOURCE_TYPES[(idx + dir + RESOURCE_TYPES.length) % RESOURCE_TYPES.length];
}
const RESOURCE_TYPES: ResourceType[] = ["llm", "pods", "deploy", "sts", "ds", "rs", "svc", "cm", "sec", "pvc", "ing", "cj", "job"];

const searchEl = ref<HTMLInputElement | null>(null);
const allNamespaces = computed(() => [...new Set(pods.value.map((p) => p.namespace))].sort());
const podIssues = computed(() => filtered.value.pods.filter((p) => p.status !== "Succeeded" && (p.status !== "Running" || !p.ready || p.restarts > 0)).length);

defineExpose({ cycleTab, focusSearch: () => searchEl.value?.focus() });

const count = (t: ResourceType) => (t === "llm" ? llmEndpoints.value.length : (filtered.value as any)[t].length);
</script>

<template>
  <div>
    <div class="flex flex-col sm:flex-row sm:items-center gap-1 mb-2">
      <div class="strip gap-1 sm:flex-1 min-w-0">
        <button v-for="t in RESOURCE_TYPES" :key="t" @click="active = t" :class="{ 'tab-on': active === t }" class="tab">
          {{ t }}<span class="tab-count">{{ count(t) }}</span
          ><span v-if="t === 'pods' && podIssues" class="text-amber-300 ml-0.5" title="Pods that are not ready or have restarted">{{ podIssues }}</span>
        </button>
      </div>
      <div class="flex items-center gap-1">
        <select v-model="namespaceFilter" class="field max-w-28" title="Namespace">
          <option value="">all ns</option>
          <option v-for="ns in allNamespaces" :key="ns" :value="ns">{{ ns }}</option>
        </select>
        <input
          ref="searchEl"
          v-model="searchFilter"
          type="search"
          placeholder="Search name or namespace"
          title="Filters every list (⌘K or /)"
          class="field placeholder-zinc-600 flex-1 min-w-0 sm:flex-none sm:w-56"
          @keydown.escape="searchEl?.blur()"
        />
        <span
          class="text-zinc-600"
          title="⌘K or / search · [ ] previous / next kind · j k move in pods · Enter open logs, shell and describe · e shell · d describe · x containers · r refresh · ` bottom panel"
          ><Keyboard :size="14"
        /></span>
        <button @click="loadResources" class="icon-btn" title="Refresh"><RefreshCw :size="13" /></button>
      </div>
    </div>

    <Failed :of="RESOURCE_NAMES" />
    <LLMPanel v-if="active === 'llm'" />

    <PodsPanel v-else-if="active === 'pods'" :pods="filtered.pods" />

    <ResourceTable v-else-if="active === 'deploy'" :rows="filtered.deploy" :cols="cols.deploy" :kind="kinds.deploy">
      <template #actions="{ row }">
        <button @click="scale(row.namespace, row.name)" class="text-zinc-600 hover:text-blue-400 mr-1" title="Scale"><ArrowUpDown :size="12" /></button>
        <button @click="restart(row.namespace, row.name)" class="text-zinc-600 hover:text-amber-400" title="Restart"><RotateCw :size="12" /></button>
      </template>
    </ResourceTable>

    <ResourceTable v-else-if="active === 'rs'" :rows="filtered.rs" :cols="cols.rs" />
    <ResourceTable v-else :rows="(filtered as any)[active]" :cols="cols[active]" :kind="kinds[active]" />
  </div>
</template>
