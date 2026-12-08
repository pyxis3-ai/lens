<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { ui } from "../lib/ui";

const first = ref<HTMLElement | null>(null);
watch(
  () => ui.dialog,
  async (dialog) => {
    if (!dialog) return;
    await nextTick();
    first.value?.focus();
  },
);
const answer = (yes: boolean) => ui.dialog!.settle(ui.dialog!.value === null ? yes : yes ? ui.dialog!.value : null);
</script>

<template>
  <div class="fixed top-2 right-2 z-50 flex flex-col items-end gap-1 text-xs max-w-[calc(100vw-1rem)]" role="status">
    <div v-for="t in ui.toasts" :key="t.id" class="card !bg-zinc-900 break-words max-w-md" :class="t.ok ? 'text-emerald-400' : 'text-red-400'">{{ t.text }}</div>
  </div>
  <div v-if="ui.dialog" class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 text-xs" @click.self="answer(false)" @keydown.stop @keydown.escape="answer(false)">
    <form class="card !bg-zinc-900 w-full max-w-lg space-y-2" role="dialog" aria-modal="true" @submit.prevent="answer(true)">
      <div class="text-zinc-200">{{ ui.dialog.text }}</div>
      <pre v-if="ui.dialog.detail" class="max-h-64 overflow-auto text-zinc-400">{{ ui.dialog.detail }}</pre>
      <input v-if="ui.dialog.value !== null" ref="first" v-model="ui.dialog.value" class="field w-full" />
      <div class="flex justify-end gap-2">
        <button type="button" class="tab" @click="answer(false)">Cancel</button>
        <button :ref="(el) => ui.dialog?.value === null && (first = el as HTMLElement)" type="submit" class="tab tab-on">OK</button>
      </div>
    </form>
  </div>
</template>
