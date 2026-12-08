<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { computed, ref } from "vue";
import { findings, goTo, loadScan, shown } from "../lib/ws";
import Failed from "./Failed.vue";

const LEVELS = { error: "text-red-400", warning: "text-amber-400", info: "text-zinc-500" } as const;
const hidden = ref(new Set<string>(["info"]));

const matching = computed(() => shown(findings.value ?? [], (f) => f.level === "error"));
const rows = computed(() => matching.value.filter((f) => !hidden.value.has(f.level)));
const count = (level: string) => matching.value.filter((f) => f.level === level).length;
const toggle = (level: string) => void (hidden.value.delete(level) || hidden.value.add(level));
import Heads from "./Heads";
</script>

<template>
  <div class="text-xs">
    <div class="strip gap-1 mb-1 text-zinc-500">
      <span class="mr-1">what is broken, risky, unused or out of date across the cluster and its server</span>
      <button v-for="(cls, level) in LEVELS" :key="level" class="tab" :class="{ 'tab-on': !hidden.has(level) }" @click="toggle(level)">
        <span :class="cls">{{ level }}</span><span class="tab-count">{{ count(level) }}</span>
      </button>
      <button class="icon-btn ml-auto" title="Scan again" @click="loadScan"><RefreshCw :size="13" /></button>
    </div>
    <Failed :of="['the scan']" />
    <div v-if="!findings" class="text-zinc-600 animate-pulse">scanning...</div>
    <div v-else class="overflow-x-auto">
      <table class="data">
        <Heads :of="['LEVEL', 'KIND', 'NS', 'NAME', 'FINDING']" />
        <tbody>
          <tr v-for="(f, i) in rows" :key="i" class="row-hover cursor-pointer" title="Go to it" @click="goTo(f.kind, f.namespace, f.name)">
            <td :class="LEVELS[f.level]">{{ f.level }}</td>
            <td class="text-zinc-500">{{ f.kind }}</td>
            <td class="text-zinc-500">{{ f.namespace }}</td>
            <td class="text-zinc-300">{{ f.name }}</td>
            <td class="text-zinc-400 !whitespace-normal">{{ f.message }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
