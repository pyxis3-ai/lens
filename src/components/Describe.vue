<script setup lang="ts">
import { Check, Pencil, X } from "@lucide/vue";
import { onUnmounted, ref, watch } from "vue";
import { getJson, postJson } from "../lib/ws";
import { timeAgo } from "../lib/formatters";
import { approve } from "../lib/ui";

const props = defineProps<{ kind: string; namespace: string; name: string; head: HTMLElement | null }>();
const editing = defineModel<boolean>("editing");

const described = ref<{ object: any; editable: any; versions: { id: number; ts: number }[] } | null>(null);
const draft = ref<string | null>(null);
const error = ref("");
const pretty = (object: any) => JSON.stringify(object, (k, v) => (k === "managedFields" ? undefined : v), 2);

async function load() {
  draft.value = null;
  error.value = "";
  described.value = null;
  try {
    described.value = await getJson(`/api/describe?kind=${props.kind}&namespace=${encodeURIComponent(props.namespace)}&name=${encodeURIComponent(props.name)}`);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function send(url: string, body: object) {
  try {
    await postJson(url, body);
    await load();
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
  send("/api/resource/save", { kind: props.kind, namespace: props.namespace, name: props.name, object });
}
async function restore(e: Event) {
  const select = e.target as HTMLSelectElement;
  const version = Number(select.value);
  select.value = "";
  if (await approve(`Put ${props.namespace}/${props.name} back to how it was before that change?`)) send("/api/resource/restore", { version });
}

watch(() => [props.kind, props.namespace, props.name], load, { immediate: true });
watch(draft, (d) => (editing.value = d !== null));
onUnmounted(() => (editing.value = false));
</script>

<template>
  <Teleport v-if="head" :to="head">
    <span v-if="error" class="text-red-400">{{ error }}</span>
    <template v-if="described?.object">
      <template v-if="draft === null">
        <button class="icon-btn" title="Edit" @click.stop="draft = pretty(described.editable)"><Pencil :size="12" /></button>
        <select v-if="described.versions.length" class="field" title="Put back an earlier version" @click.stop @change="restore">
          <option value="">earlier versions ({{ described.versions.length }})</option>
          <option v-for="v in described.versions" :key="v.id" :value="v.id">before the change {{ timeAgo(new Date(v.ts * 1000).toISOString()) }} ago</option>
        </select>
      </template>
      <template v-else>
        <button class="text-emerald-400 hover:text-emerald-300" title="Save" @click.stop="save"><Check :size="13" /></button>
        <button class="icon-btn" title="Cancel" @click.stop="((draft = null), (error = ''))"><X :size="13" /></button>
      </template>
    </template>
  </Teleport>
  <textarea v-if="draft !== null" v-model="draft" spellcheck="false" class="block w-full h-96 p-2 bg-zinc-950 text-xs text-zinc-300 outline-none resize-y" @click.stop />
  <div v-else class="overflow-auto max-h-96 p-2">
    <pre v-if="!described && !error" class="text-xs text-zinc-600 animate-pulse">loading...</pre>
    <pre v-else class="text-xs text-zinc-400 whitespace-pre-wrap break-all">{{ pretty(described?.object) }}</pre>
  </div>
</template>
