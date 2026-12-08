<script setup lang="ts">
import { Ban } from "@lucide/vue";
import { computed, watch } from "vue";
import { geo, locate, machine, postJson } from "../lib/ws";
import { act, approve } from "../lib/ui";

const props = defineProps<{ ip: string; bannable?: boolean }>();
watch(() => props.ip, locate, { immediate: true });
const found = computed(() => geo[props.ip]);

async function ban() {
  if (await approve(`Ban ${props.ip} from every port of this server, with no end date?`)) await act(`Banning ${props.ip}`, () => postJson("/api/security/ban", { ip: props.ip }));
}
</script>

<template>
  <span :title="found ? [found.place, found.network].filter(Boolean).join(' · ') : undefined"
    >{{ ip }}<span v-if="found" class="text-zinc-600 ml-1.5">{{ found.country }} {{ found.network }}</span
    ><button v-if="bannable && machine?.banJail" class="text-zinc-600 hover:text-red-400 ml-1.5" title="Ban this address" @click.stop="ban"><Ban :size="11" /></button
  ></span>
</template>
