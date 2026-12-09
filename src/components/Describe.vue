<script setup lang="ts">
import { Check, CornerLeftUp, Pencil, Trash2, X } from "@lucide/vue";
import { onUnmounted, ref, watch } from "vue";
import { getJson, goTo, postJson, removeAll } from "../lib/ws";
import { timeAgo } from "../lib/formatters";
import { approve } from "../lib/ui";

const props = defineProps<{ kind: string; namespace: string; name: string; head: HTMLElement | null }>();
const editing = defineModel<boolean>("editing");
const emit = defineEmits<{ gone: [] }>();

const described = ref<{ object: any; editable: any; versions: { id: number; ts: number }[]; owner?: { kind: string; name: string } | null; usedBy?: string[] } | null>(null);
const draft = ref<string | null>(null);
const error = ref("");
let latest = "";
const pretty = (object: any) => JSON.stringify(object, (k, v) => (k === "managedFields" ? undefined : v), 2);

const attempt = (run: () => Promise<unknown>) => run().catch((e) => (error.value = (e as Error).message));
function load() {
  draft.value = described.value = null;
  error.value = "";
  const url = `/api/describe?kind=${props.kind}&namespace=${encodeURIComponent(props.namespace)}&name=${encodeURIComponent(props.name)}`;
  const asked = (latest = url);
  return attempt(async () => {
    const got = await getJson(url);
    if (latest === asked) described.value = got;
  });
}
const send = (url: string, body: () => object) => attempt(async () => (await postJson(url, body()), load()));
const save = () => send("/api/resource/save", () => ({ kind: props.kind, namespace: props.namespace, name: props.name, object: JSON.parse(draft.value!) }));
const remove = async () => (await removeAll(props.kind, [props])) && emit("gone");
async function restore(e: Event) {
  const select = e.target as HTMLSelectElement;
  const version = Number(select.value);
  select.value = "";
  if (await approve(`Put ${props.namespace}/${props.name} back to how it was before that change?`)) send("/api/resource/restore", () => ({ version }));
}

watch(() => [props.kind, props.namespace, props.name], load, { immediate: true });
watch(draft, (d) => (editing.value = d !== null));
onUnmounted(() => (editing.value = false));
</script>

<template>
  <Teleport v-if="head" :to="head">
    <span v-if="error" class="text-red-400">{{ error }}</span>
    <template v-if="described?.object">
      <button v-if="described.owner" class="tab" title="Go to what runs this" @click.stop="goTo(described.owner.kind, namespace, described.owner.name)">
        <CornerLeftUp :size="12" /> {{ described.owner.kind }} {{ described.owner.name }}
      </button>
      <template v-if="!described.editable" />
      <template v-else-if="draft === null">
        <button class="icon-btn" title="Edit" @click.stop="draft = pretty(described.editable)"><Pencil :size="12" /></button>
        <button class="icon-btn hover:text-red-400" title="Delete" @click.stop="remove"><Trash2 :size="12" /></button>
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
    <div v-if="described?.usedBy" class="text-xs text-zinc-500 mb-1">
      {{ described.usedBy.length ? "used by" : "used by no pod" }}
      <button v-for="pod in described.usedBy" :key="pod" class="tab" @click.stop="goTo('pod', namespace, pod)">{{ pod }}</button>
    </div>
    <pre v-if="!described && !error" class="text-xs text-zinc-600 animate-pulse">loading...</pre>
    <pre v-else class="text-xs text-zinc-400 whitespace-pre-wrap break-all">{{ pretty(described?.object) }}</pre>
  </div>
</template>
