<script setup lang="ts">
import { computed, watch } from "vue";
import { geo, locate } from "../lib/ws";

const props = defineProps<{ ip: string }>();
watch(() => props.ip, locate, { immediate: true });
const found = computed(() => geo[props.ip]);
</script>

<template>
  <span :title="found ? [found.place, found.network].filter(Boolean).join(' · ') : undefined"
    >{{ ip }}<span v-if="found" class="text-zinc-600 ml-1.5">{{ found.country }} {{ found.network }}</span></span
  >
</template>
