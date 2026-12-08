<script setup lang="ts">
import { LockOpen } from "@lucide/vue";
import { computed, ref } from "vue";
import type { SecuritySummary } from "../lib/types";
import { getJson, hostAccess, postJson } from "../lib/ws";
import Ip from "./Ip.vue";
import { act, approve, load } from "../lib/ui";

const props = defineProps<{ data: SecuritySummary | null }>();
const expandedJail = ref<string | null>(null);
const bans = ref<{ ip: string; until?: string }[]>([]);
const jails = computed(() => Object.entries(props.data?.fail2ban ?? {}).sort(([a, x], [b, y]) => y.banned - x.banned || a.localeCompare(b)));

async function expand(name: string | null) {
  expandedJail.value = name;
  bans.value = name && !hostAccess.value ? props.data!.fail2ban[name].bannedIPs.map((ip) => ({ ip })) : [];
  if (name && hostAccess.value) await load("bans", async () => (bans.value = await getJson(`/api/security/bans?jail=${name}`)));
}

async function unban(jail: string, ip: string) {
  if ((await approve(`Lift the ban on ${ip} in ${jail}?`)) && (await act(`Lifting the ban on ${ip}`, () => postJson("/api/security/unban", { jail, ip })))) await expand(jail);
}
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
          <tr class="cursor-pointer" :class="expandedJail === name ? 'bg-zinc-800/30' : 'row-hover'" @click="expand(expandedJail === name ? null : name)">
            <td class="text-zinc-500">{{ expandedJail === name ? "▾" : "▸" }}</td>
            <td class="text-zinc-300 whitespace-nowrap">{{ name }}</td>
            <td class="text-right" :class="jail.banned ? 'text-red-400' : 'text-zinc-600'">{{ jail.banned }}</td>
            <td class="text-right text-zinc-500">{{ jail.totalBanned }}</td>
            <td class="text-right" :class="jail.probes ? 'text-amber-400' : 'text-zinc-600'">{{ jail.probes }}</td>
            <td class="text-right text-zinc-500">{{ jail.uniqueProbeIPs }}</td>
            <td></td>
          </tr>
          <tr v-if="expandedJail === name" class="bg-zinc-900/30">
            <td colspan="7" class="px-4 py-1.5">
              <div class="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-2 items-start">
                <div>
                  <div class="text-zinc-500 mb-0.5">banned now ({{ bans.length }})</div>
                  <table class="data">
                    <tbody>
                      <tr v-for="ban in bans" :key="ban.ip" class="row-hover">
                        <td class="text-red-400"><Ip :ip="ban.ip" /></td>
                        <td class="text-zinc-500 whitespace-nowrap">{{ !ban.until ? "" : ban.until.startsWith("9999") ? "no end date" : `until ${ban.until}` }}</td>
                        <td class="text-right">
                          <button v-if="hostAccess" class="text-zinc-600 hover:text-emerald-400" title="Lift this ban" @click.stop="unban(name, ban.ip)"><LockOpen :size="12" /></button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div v-if="jail.probeIPs.length">
                  <div class="text-zinc-500 mb-0.5">recent attempts from ({{ jail.uniqueProbeIPs }})</div>
                  <table class="data">
                    <tbody>
                      <tr v-for="ip in jail.probeIPs" :key="ip" class="row-hover">
                        <td class="text-amber-400/80"><Ip :ip="ip" bannable /></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
