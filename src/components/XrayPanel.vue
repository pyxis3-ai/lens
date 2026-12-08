<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import { getJson, goTo, shown } from "../lib/ws";
import { load } from "../lib/ui";
import { tabOf } from "../lib/kinds";
import Failed from "./Failed.vue";

type Branch = { kind: string; namespace: string; name: string; ok: boolean; note?: string; children: Branch[] };
const tree = ref<Branch[] | null>(null);
const closed = ref(new Set<string>());
const id = (b: Branch) => `${b.kind}/${b.namespace}/${b.name}`;
const refresh = () => load("the tree", async () => (tree.value = await getJson("/api/xray")));
onMounted(refresh);

const lines = computed(() => {
  const out: { branch: Branch; depth: number; root: boolean }[] = [];
  const walk = (branch: Branch, depth: number) => {
    out.push({ branch, depth, root: !depth });
    if (depth || !closed.value.has(id(branch))) for (const child of branch.children) walk(child, depth + 1);
  };
  for (const root of shown(tree.value ?? [], (b) => !b.ok)) walk(root, 0);
  return out;
});
const fold = (b: Branch) => void (closed.value.delete(id(b)) || closed.value.add(id(b)));
</script>

<template>
  <div class="text-xs">
    <div class="strip gap-2 mb-1 text-zinc-500">
      <span>every workload down to its pods, their containers and what they read</span>
      <button class="icon-btn ml-auto" title="Refresh" @click="refresh"><RefreshCw :size="13" /></button>
    </div>
    <Failed :of="['the tree']" />
    <div v-if="!tree" class="text-zinc-600 animate-pulse">loading...</div>
    <div v-for="{ branch, depth, root } in lines" :key="`${depth}/${id(branch)}`" class="strip gap-2 row-hover" :style="{ paddingLeft: `${depth * 1.25}rem` }">
      <button v-if="root" class="text-zinc-600 w-3" @click="fold(branch)">{{ closed.has(id(branch)) ? "▸" : "▾" }}</button>
      <span :class="branch.ok ? 'text-emerald-400' : 'text-red-400'">●</span>
      <span class="text-zinc-600 w-24">{{ branch.kind }}</span>
      <button v-if="tabOf(branch.kind)" class="text-zinc-300 hover:text-emerald-400" @click="goTo(branch.kind, branch.namespace, branch.name)">{{ branch.name }}</button>
      <span v-else class="text-zinc-400">{{ branch.name }}</span>
      <span v-if="root" class="text-zinc-600">{{ branch.namespace }}</span>
      <span class="text-zinc-600 truncate">{{ branch.note }}</span>
    </div>
  </div>
</template>
