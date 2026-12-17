<script setup lang="ts">
import { BellOff, BellRing, Check, X, Pencil, OctagonAlert, TriangleAlert } from "@lucide/vue";
import { ref, computed } from "vue";
import { activeAlerts, dismissAlert, alertThresholds, saveThreshold } from "../lib/ws";
import Failed from "./Failed.vue";

const editId = ref("");
const editWarn = ref(0);
const editCrit = ref(0);

const critical = (a: { level: string }) => Number(a.level === "critical");
const sorted = computed(() => [...activeAlerts.value].sort((a, b) => Number(a.dismissed) - Number(b.dismissed) || critical(b) - critical(a) || b.ts - a.ts));
const startEdit = (id: string, warn: number, crit: number) => ([editId.value, editWarn.value, editCrit.value] = [id, warn, crit]);
const saveEdit = async () => editId.value && (await saveThreshold(editId.value, editWarn.value, editCrit.value)) && (editId.value = "");
</script>

<template>
  <div class="space-y-3">
    <div class="space-y-0.5">
      <div v-if="!sorted.length" class="text-zinc-600">No alerts.</div>
      <div v-for="a in sorted" :key="a.id" class="flex items-center gap-2" :class="a.dismissed ? 'text-zinc-500' : a.level === 'critical' ? 'text-red-400' : 'text-amber-400'">
        <component :is="a.level === 'critical' ? OctagonAlert : TriangleAlert" :size="13" class="shrink-0" />
        <span class="flex-1">{{ a.message }}</span>
        <button @click="dismissAlert(a.id, !a.dismissed)" class="icon-btn" :title="a.dismissed ? 'Dismissed until it clears. Bring it back' : 'Dismiss until it clears'">
          <component :is="a.dismissed ? BellRing : BellOff" :size="13" />
        </button>
      </div>
    </div>

    <div class="space-y-1">
      <div class="text-zinc-500">THRESHOLDS</div>
      <Failed :of="['alert thresholds']" />
      <div v-for="(t, id) in alertThresholds" :key="id" class="strip gap-2">
        <span class="text-zinc-400 w-16">{{ id }}</span>
        <template v-if="editId === id">
          <label class="text-zinc-600">warn:</label>
          <input v-model.number="editWarn" type="number" class="field w-14" />
          <label class="text-zinc-600">crit:</label>
          <input v-model.number="editCrit" type="number" class="field w-14" />
          <button @click="saveEdit" class="text-emerald-400 hover:text-emerald-300" title="Save"><Check :size="13" /></button>
          <button @click="editId = ''" class="icon-btn" title="Cancel"><X :size="13" /></button>
        </template>
        <template v-else>
          <span class="text-amber-400">warn:{{ t.warn }}</span>
          <span class="text-red-400">crit:{{ t.crit }}</span>
          <button @click="startEdit(String(id), t.warn, t.crit)" class="icon-btn" title="Edit"><Pencil :size="12" /></button>
        </template>
      </div>
    </div>
  </div>
</template>
