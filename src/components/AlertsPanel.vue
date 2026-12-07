<script setup lang="ts">
import { Check, X, Pencil, OctagonAlert, TriangleAlert } from "@lucide/vue";
import { ref, computed } from "vue";
import { activeAlerts, ackAlert, dismissAlert, alertThresholds, saveThreshold } from "../lib/ws";

const editId = ref("");
const editWarn = ref(0);
const editCrit = ref(0);

const sorted = computed(() =>
  [...activeAlerts.value].sort((a, b) => {
    if (a.level === "critical" && b.level !== "critical") return -1;
    if (b.level === "critical" && a.level !== "critical") return 1;
    return b.ts - a.ts;
  }),
);

function startEdit(id: string, warn: number, crit: number) {
  editId.value = id;
  editWarn.value = warn;
  editCrit.value = crit;
}

async function saveEdit() {
  if (!editId.value) return;
  await saveThreshold(editId.value, editWarn.value, editCrit.value);
  editId.value = "";
}
</script>

<template>
  <div class="px-3 py-2 text-xs space-y-3">
    <div class="space-y-0.5">
      <div v-if="!sorted.length" class="text-zinc-600">No alerts.</div>
      <div v-for="a in sorted" :key="a.id" class="flex items-center gap-2" :class="a.level === 'critical' ? 'text-red-400' : 'text-amber-400'">
        <component :is="a.level === 'critical' ? OctagonAlert : TriangleAlert" :size="13" class="shrink-0" />
        <span class="flex-1" :class="a.acknowledged ? 'opacity-50' : ''">{{ a.message }}</span>
        <button v-if="!a.acknowledged" @click="ackAlert(a.id)" class="text-zinc-600 hover:text-zinc-400" title="Acknowledge"><Check :size="13" /></button>
        <button @click="dismissAlert(a.id)" class="text-zinc-600 hover:text-zinc-400" title="Dismiss"><X :size="13" /></button>
      </div>
    </div>

    <div class="space-y-1">
      <div class="text-zinc-500">THRESHOLDS</div>
      <div v-for="(t, id) in alertThresholds" :key="id" class="flex items-center gap-2">
        <span class="text-zinc-400 w-16">{{ id }}</span>
        <template v-if="editId === id">
          <label class="text-zinc-600">warn:</label>
          <input v-model.number="editWarn" type="number" class="bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs rounded px-1 py-0 w-14" />
          <label class="text-zinc-600">crit:</label>
          <input v-model.number="editCrit" type="number" class="bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs rounded px-1 py-0 w-14" />
          <button @click="saveEdit" class="text-emerald-400 hover:text-emerald-300" title="Save"><Check :size="13" /></button>
          <button @click="editId = ''" class="text-zinc-600 hover:text-zinc-400" title="Cancel"><X :size="13" /></button>
        </template>
        <template v-else>
          <span class="text-amber-400">warn:{{ t.warn }}</span>
          <span class="text-red-400">crit:{{ t.crit }}</span>
          <button @click="startEdit(String(id), t.warn, t.crit)" class="text-zinc-600 hover:text-zinc-400" title="Edit"><Pencil :size="12" /></button>
        </template>
      </div>
    </div>
  </div>
</template>
