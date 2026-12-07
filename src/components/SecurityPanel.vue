<script setup lang="ts">
import { computed, ref } from "vue";
import type { SecuritySummary } from "../lib/types";

const props = defineProps<{ data: SecuritySummary | null }>();
const expandedJail = ref<string | null>(null);
const jails = computed(() => Object.entries(props.data?.fail2ban ?? {}).sort(([a, x], [b, y]) => y.banned - x.banned || a.localeCompare(b)));
</script>

<template>
  <div v-if="data">
    <div class="flex items-center gap-4 mb-2">
      <span class="text-zinc-500">FAIL2BAN</span>
      <span class="text-zinc-400"
        >banned now:<span :class="data.totalBanned ? 'text-red-400' : 'text-zinc-600'">{{ data.totalBanned }}</span></span
      >
      <span class="text-zinc-400"
        >attempts:<span :class="data.totalProbes ? 'text-amber-400' : 'text-zinc-600'">{{ data.totalProbes }}</span></span
      >
    </div>
    <table class="data">
      <thead>
        <tr title="Bans and attempts are counted from the current fail2ban log">
          <th class="w-4"></th>
          <th>JAIL</th>
          <th class="text-right">BANNED NOW</th>
          <th class="text-right">BANS</th>
          <th class="text-right">ATTEMPTS</th>
          <th class="text-right">ADDRESSES</th>
          <th class="w-full"></th>
        </tr>
      </thead>
      <tbody>
        <template v-for="[name, jail] in jails" :key="name">
          <tr class="cursor-pointer" :class="expandedJail === name ? 'bg-zinc-800/30' : 'row-hover'" @click="expandedJail = expandedJail === name ? null : name">
            <td class="text-zinc-500">{{ expandedJail === name ? "▾" : "▸" }}</td>
            <td class="text-zinc-300 whitespace-nowrap">{{ name }}</td>
            <td class="text-right" :class="jail.banned ? 'text-red-400' : 'text-zinc-600'">{{ jail.banned }}</td>
            <td class="text-right text-zinc-500">{{ jail.totalBanned }}</td>
            <td class="text-right" :class="jail.probes ? 'text-amber-400' : 'text-zinc-600'">{{ jail.probes }}</td>
            <td class="text-right text-zinc-500">{{ jail.uniqueProbeIPs }}</td>
            <td></td>
          </tr>
          <tr v-if="expandedJail === name" class="bg-zinc-900/30">
            <td colspan="7" class="px-4 py-1.5 space-y-1">
              <div class="text-zinc-500">banned now ({{ jail.bannedIPs.length }})</div>
              <div class="flex flex-wrap gap-1">
                <span v-for="ip in jail.bannedIPs" :key="ip" class="bg-red-900/20 text-red-400 px-1.5 rounded">{{ ip }}</span>
              </div>
              <template v-if="jail.probeIPs.length">
                <div class="text-zinc-500">recent attempts from ({{ jail.uniqueProbeIPs }})</div>
                <div class="flex flex-wrap gap-1">
                  <span v-for="ip in jail.probeIPs" :key="ip" class="bg-amber-900/20 text-amber-400/80 px-1.5 rounded">{{ ip }}</span>
                </div>
              </template>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
