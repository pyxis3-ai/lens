<script setup lang="ts">
import { X } from "@lucide/vue";
import { ref, onMounted, onUnmounted } from "vue";
import type { ResourceCol } from "../lib/types";
import Describe from "./Describe.vue";

const props = defineProps<{ rows: any[]; cols: ResourceCol[]; kind?: string }>();

const open = ref<any>(null);
const editing = ref(false);
const head = ref<HTMLElement | null>(null);
const key = (r: any) => `${r.namespace}/${r.name}`;
const cellCls = (c: ResourceCol, r: any) => (typeof c.cls === "function" ? c.cls(r) : c.cls || "text-zinc-400");

function toggle(r: any) {
  if (props.kind) open.value = open.value && key(open.value) === key(r) ? null : r;
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && open.value && !editing.value) {
    open.value = null;
    e.stopPropagation();
  }
}
onMounted(() => document.addEventListener("keydown", onKey));
onUnmounted(() => document.removeEventListener("keydown", onKey));
</script>

<template>
  <div class="overflow-x-auto">
    <table class="data">
      <thead>
        <tr>
          <th v-for="c in cols" :key="c.h" :class="c.r ? 'text-right' : 'text-left'">{{ c.h }}</th>
          <th v-if="$slots.actions" class="text-right">ACT</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="r in rows" :key="key(r)">
          <tr :class="[kind && 'cursor-pointer', open && key(open) === key(r) ? 'bg-emerald-900/20 border-l-2 border-l-emerald-500' : 'row-hover']" @click="toggle(r)">
            <td v-for="c in cols" :key="c.h" :class="[c.r && 'text-right', cellCls(c, r)]">{{ c.val(r) }}</td>
            <td v-if="$slots.actions" class="text-right" @click.stop><slot name="actions" :row="r" /></td>
          </tr>
          <tr v-if="open && key(open) === key(r)" class="bg-emerald-900/10">
            <td :colspan="cols.length + ($slots.actions ? 1 : 0)" class="p-0">
              <div class="drill-head">
                <span class="text-emerald-400">{{ editing ? "edit" : "describe" }}</span>
                <div :ref="(el) => (head = el as HTMLElement)" class="flex items-center gap-2 ml-auto" />
                <button class="icon-btn" title="Close" @click.stop="open = null"><X :size="13" /></button>
              </div>
              <Describe v-model:editing="editing" :kind="kind!" :namespace="open.namespace" :name="open.name" :head="head" />
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
