<script setup lang="ts">
import { RefreshCw, TriangleAlert } from "@lucide/vue";
import { ref } from "vue";
import { events, certificates, loadEvents } from "../lib/ws";
import { timeAgo, daysUntil } from "../lib/formatters";
import Failed from "./Failed.vue";

type EventView = "events" | "certs";
const EVENT_VIEWS: EventView[] = ["events", "certs"];
const active = ref<EventView>("events");

const expandedEvent = ref(-1);
</script>

<template>
  <div>
    <div class="flex items-center gap-1 mb-2">
      <button v-for="t in EVENT_VIEWS" :key="t" @click="active = t" :class="{ 'tab-on': active === t }" class="tab">
        {{ t }}
        <span class="tab-count">{{ t === "events" ? events.length : certificates.length }}</span>
      </button>
      <button @click="loadEvents" class="icon-btn ml-auto" title="Refresh"><RefreshCw :size="13" /></button>
    </div>

    <Failed :of="['events and certificates']" />
    <div v-if="active === 'events'">
      <div v-if="!events.length" class="text-zinc-600 text-xs animate-pulse">loading...</div>
      <div v-else class="overflow-x-auto">
        <table class="data">
          <thead>
            <tr>
              <th>AGE</th>
              <th>TYPE</th>
              <th>NS</th>
              <th>OBJECT</th>
              <th>REASON</th>
              <th>MESSAGE</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="(e, i) in events" :key="i">
              <tr
                class="cursor-pointer"
                :class="[e.type === 'Warning' ? 'text-amber-300/80' : 'text-zinc-400', expandedEvent === i ? 'bg-zinc-800/30' : 'row-hover']"
                @click="expandedEvent = expandedEvent === i ? -1 : i"
              >
                <td class="text-zinc-600 whitespace-nowrap">{{ timeAgo(e.time) }}</td>
                <td :class="e.type === 'Warning' ? 'text-amber-400' : 'text-zinc-500'"><TriangleAlert v-if="e.type === 'Warning'" :size="12" /><template v-else>·</template></td>
                <td class="text-zinc-500">{{ e.namespace }}</td>
                <td class="max-w-36 truncate">{{ e.object }}</td>
                <td>{{ e.reason }}</td>
                <td class="max-w-96 truncate text-zinc-500">{{ e.message }}</td>
              </tr>
              <tr v-if="expandedEvent === i" class="bg-zinc-900/30">
                <td colspan="6" class="px-4 py-2 text-xs text-zinc-400 whitespace-pre-wrap">{{ e.message }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <div v-else-if="active === 'certs'">
      <div v-if="!certificates.length" class="text-zinc-600 text-xs animate-pulse">loading...</div>
      <div v-else class="overflow-x-auto">
        <table class="data">
          <thead>
            <tr>
              <th class="w-4"></th>
              <th>NS</th>
              <th>NAME</th>
              <th class="text-right">EXPIRES</th>
              <th class="text-right">DOMAINS</th>
              <th>DNS NAMES</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="cert in certificates" :key="cert.name" class="row-hover">
              <td :class="cert.ready ? 'text-emerald-400' : 'text-red-400'">{{ cert.ready ? "●" : "✕" }}</td>
              <td class="text-zinc-500">{{ cert.namespace }}</td>
              <td class="text-zinc-300">{{ cert.name }}</td>
              <td class="text-right" :class="daysUntil(cert.notAfter) < 14 ? 'text-amber-400' : 'text-zinc-600'">{{ daysUntil(cert.notAfter) }}d</td>
              <td class="text-right text-zinc-400">{{ cert.dnsNames?.length }}</td>
              <td class="text-zinc-600 max-w-96 truncate">{{ cert.dnsNames?.join(", ") }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
