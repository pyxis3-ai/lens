<script setup lang="ts">
import { Check, Pencil, X } from "@lucide/vue";
import { ref, onMounted, onUnmounted } from "vue";
import type { ResourceCol } from "../lib/types";
import { getJson, postJson } from "../lib/ws";
import { timeAgo } from "../lib/formatters";
import { approve } from "../lib/ui";

const props = defineProps<{ rows: any[]; cols: ResourceCol[]; kind?: string }>();

const open = ref<any>(null);
const described = ref<{ object: any; editable: any; versions: { id: number; ts: number }[] } | null>(null);
const draft = ref<string | null>(null);
const error = ref("");
const key = (r: any) => `${r.namespace}/${r.name}`;
const cellCls = (c: ResourceCol, r: any) => (typeof c.cls === "function" ? c.cls(r) : c.cls || "text-zinc-400");
const pretty = (object: any) => JSON.stringify(object, (k, v) => (k === "managedFields" ? undefined : v), 2);

async function describe(r: any) {
  draft.value = null;
  error.value = "";
  described.value = null;
  open.value = r;
  try {
    described.value = await getJson(`/api/describe?kind=${props.kind}&namespace=${encodeURIComponent(r.namespace)}&name=${encodeURIComponent(r.name)}`);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function toggle(r: any) {
  if (!props.kind) return;
  if (open.value && key(open.value) === key(r)) open.value = null;
  else describe(r);
}
async function send(url: string, body: object) {
  try {
    await postJson(url, body);
    await describe(open.value);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function save() {
  let object;
  try {
    object = JSON.parse(draft.value!);
  } catch (e) {
    return (error.value = (e as Error).message);
  }
  send("/api/resource/save", { kind: props.kind, namespace: open.value.namespace, name: open.value.name, object });
}
async function restore(e: Event) {
  const select = e.target as HTMLSelectElement;
  const version = Number(select.value);
  select.value = "";
  if (await approve(`Put ${key(open.value)} back to how it was before that change?`)) send("/api/resource/restore", { version });
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && open.value && draft.value === null) {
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
                <span class="text-emerald-400">{{ draft === null ? "describe" : "edit" }}</span>
                <span v-if="error" class="text-red-400">{{ error }}</span>
                <template v-if="described?.object">
                  <template v-if="draft === null">
                    <button class="icon-btn ml-auto" title="Edit" @click.stop="draft = pretty(described.editable)"><Pencil :size="12" /></button>
                    <select v-if="described.versions.length" class="field" title="Put back an earlier version" @click.stop @change="restore">
                      <option value="">earlier versions ({{ described.versions.length }})</option>
                      <option v-for="v in described.versions" :key="v.id" :value="v.id">before the change {{ timeAgo(new Date(v.ts * 1000).toISOString()) }} ago</option>
                    </select>
                  </template>
                  <template v-else>
                    <button class="text-emerald-400 hover:text-emerald-300 ml-auto" title="Save" @click.stop="save"><Check :size="13" /></button>
                    <button class="icon-btn" title="Cancel" @click.stop="((draft = null), (error = ''))"><X :size="13" /></button>
                  </template>
                </template>
                <button class="icon-btn" :class="!described?.object && 'ml-auto'" title="Close" @click.stop="open = null"><X :size="13" /></button>
              </div>
              <textarea v-if="draft !== null" v-model="draft" spellcheck="false" class="block w-full h-96 p-2 bg-zinc-950 text-xs text-zinc-300 outline-none resize-y" @click.stop />
              <div v-else class="overflow-auto max-h-96 p-2">
                <pre v-if="!described && !error" class="text-xs text-zinc-600 animate-pulse">loading...</pre>
                <pre v-else class="text-xs text-zinc-400 whitespace-pre-wrap break-all">{{ pretty(described?.object) }}</pre>
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
