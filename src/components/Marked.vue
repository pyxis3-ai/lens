<script setup lang="ts">
defineProps<{ count: number }>();
defineEmits<{ clear: [] }>();
</script>

<template>
  <div v-if="count" class="strip gap-1 mb-1 text-xs text-zinc-400">
    <span class="mr-1">{{ count }} selected</span>
    <slot />
    <button class="tab" @click="$emit('clear')">clear</button>
  </div>
</template>
