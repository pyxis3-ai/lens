<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import { ref } from "vue";
import { events } from "../lib/ws";
import type { K8sEvent } from "../lib/types";
import { timeAgo } from "../lib/formatters";
import Failed from "./Failed.vue";

const expandedEvent = ref("");
const keyOf = (e: K8sEvent) => [e.time, e.namespace, e.object, e.reason].join("|");
import Heads from "./Heads";
</script>

<template>
  <div>
    <div class="strip gap-1 mb-2">
      <span class="text-zinc-500">EVENTS</span><span v-if="events" class="tab-count">{{ events.length }}</span>
    </div>

    <Failed :of="['events']" />
    <div>
      <div v-if="!events" class="text-zinc-600 text-xs animate-pulse">loading...</div>
      <div v-else-if="!events.length" class="text-zinc-600 text-xs">No events.</div>
      <div v-else class="overflow-x-auto @container">
        <table class="data">
          <Heads :of="['AGE', 'TYPE', 'NS', 'OBJECT', 'REASON', 'MESSAGE']" />
          <tbody>
            <template v-for="(e, i) in events" :key="i">
              <tr
                class="cursor-pointer"
                :class="[e.type === 'Warning' ? 'text-amber-300/80' : 'text-zinc-400', expandedEvent === keyOf(e) ? 'bg-zinc-800/30' : 'row-hover']"
                @click="expandedEvent = expandedEvent === keyOf(e) ? '' : keyOf(e)"
              >
                <td class="text-zinc-600 whitespace-nowrap">{{ timeAgo(e.time) }}</td>
                <td :class="e.type === 'Warning' ? 'text-amber-400' : 'text-zinc-500'"><TriangleAlert v-if="e.type === 'Warning'" :size="12" /><template v-else>·</template></td>
                <td class="text-zinc-500">{{ e.namespace }}</td>
                <td class="max-w-36 truncate">{{ e.object }}</td>
                <td>{{ e.reason }}</td>
                <td class="max-w-96 truncate text-zinc-500">{{ e.message }}</td>
              </tr>
              <tr v-if="expandedEvent === keyOf(e)" class="bg-zinc-900/30">
                <td colspan="6" class="p-0">
                  <div class="sticky left-0 w-[100cqw] px-4 py-2 text-xs text-zinc-400 whitespace-pre-wrap">{{ e.message }}</div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
