<script setup lang="ts">
import { ArrowDown, ArrowUp, Trash2, X } from "@lucide/vue";
import { computed, ref, shallowRef, onMounted, onUnmounted } from "vue";
import type { ResourceCol } from "../lib/types";
import { copy, useMarks } from "../lib/ui";
import { removeAll } from "../lib/ws";
import Describe from "./Describe.vue";
import Marked from "./Marked.vue";

const props = defineProps<{ rows: any[]; cols: ResourceCol[]; kind: string; readOnly?: boolean }>();

const open = ref<any>(null);
const editing = ref(false);
const head = ref<HTMLElement | null>(null);
const sort = shallowRef<{ col: ResourceCol; down: boolean } | null>(null);
const key = (r: any) => `${r.namespace}/${r.name}`;
const cellCls = (c: ResourceCol, r: any) => (typeof c.cls === "function" ? c.cls(r) : c.cls || "text-zinc-400");
const marks = useMarks(() => props.rows, key);
const { marked, chosen, all } = marks;
const width = computed(() => props.cols.length + 2 - Number(!!props.readOnly));

const sorted = computed(() => {
  if (!sort.value) return props.rows;
  const { col, down } = sort.value;
  const of = col.sort ?? col.val;
  const order = (a: any, b: any) => (typeof a === "number" && typeof b === "number" ? a - b : String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true }));
  return [...props.rows].sort((a, b) => order(of(a), of(b)) * (down ? -1 : 1));
});
const sortBy = (col: ResourceCol) => (sort.value = sort.value?.col === col ? (sort.value.down ? null : { col, down: true }) : { col, down: false });

const toggle = (r: any) => (open.value = open.value && key(open.value) === key(r) ? null : r);
const removeChosen = async () => (await removeAll(props.kind, chosen.value)) && marks.clear();
function onKey(e: KeyboardEvent) {
  if (!open.value || editing.value || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, select")) return;
  if (e.key === "Escape") {
    open.value = null;
    e.stopPropagation();
  } else if (e.key === "c") copy(open.value.name);
  else if (e.key === "n" && open.value.namespace) copy(open.value.namespace);
}
onMounted(() => document.addEventListener("keydown", onKey));
onUnmounted(() => document.removeEventListener("keydown", onKey));
</script>

<template>
  <Marked :count="chosen.length" @clear="marks.clear">
    <slot name="bulk" :rows="chosen" />
    <button class="tab hover:text-red-400" @click="removeChosen"><Trash2 :size="12" /> delete</button>
  </Marked>
  <div class="overflow-x-auto @container">
    <table class="data">
      <thead>
        <tr class="select-none">
          <th v-if="!readOnly" class="w-4"><input v-model="all" type="checkbox" class="accent-emerald-500" title="Select all" /></th>
          <th v-for="c in cols" :key="c.h" class="cursor-pointer hover:text-zinc-400" :class="c.r ? 'text-right' : 'text-left'" @click="sortBy(c)">
            {{ c.h }}<component :is="sort?.down ? ArrowDown : ArrowUp" v-if="sort?.col === c" :size="10" class="ml-0.5" />
          </th>
          <th class="text-right sticky right-0 bg-zinc-950">ACT</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="r in sorted" :key="key(r)">
          <tr class="cursor-pointer" :class="open && key(open) === key(r) ? 'bg-emerald-900/20 border-l-2 border-l-emerald-500' : 'row-hover'" @click="toggle(r)">
            <td v-if="!readOnly" @click.stop><input type="checkbox" class="accent-emerald-500" :checked="marked.has(key(r))" @change="marks.toggle(r)" /></td>
            <td v-for="c in cols" :key="c.h" :class="[c.r && 'text-right', cellCls(c, r)]">{{ c.val(r) }}</td>
            <td class="text-right sticky right-0 bg-zinc-950" @click.stop><slot name="actions" :row="r" /></td>
          </tr>
          <tr v-if="open && key(open) === key(r)" class="bg-emerald-900/10">
            <td :colspan="width" class="p-0">
              <div class="sticky left-0 w-[100cqw]">
                <div class="drill-head">
                  <span class="text-emerald-400">{{ editing ? "edit" : "describe" }}</span>
                  <div :ref="(el) => (head = el as HTMLElement)" class="flex items-center gap-2 ml-auto" />
                  <span class="text-zinc-600 text-xs">c:copy name n:namespace esc</span>
                  <button class="icon-btn" title="Close" @click.stop="open = null"><X :size="13" /></button>
                </div>
                <Describe v-model:editing="editing" :kind="kind" :namespace="open.namespace" :name="open.name" :head="head" @gone="open = null" />
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
