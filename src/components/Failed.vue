<script setup lang="ts">
import { ui } from "../lib/ui";

defineProps<{ of: string[] }>();
</script>

<template>
  <template v-for="what in of" :key="what">
    <div v-if="ui.failures[what]" class="text-xs text-red-400">Could not load {{ what }}: {{ ui.failures[what] }}</div>
  </template>
</template>
