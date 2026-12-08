<script setup lang="ts">
import { onMounted } from "vue";
import { sshAttacks, loadSSH } from "../lib/ws";
import { timeAgo } from "../lib/formatters";
import ExpandableList from "./ExpandableList.vue";
import Ip from "./Ip.vue";

onMounted(loadSSH);
</script>

<template>
  <div v-if="!sshAttacks" class="text-zinc-600 text-xs animate-pulse">loading...</div>
  <div v-else class="space-y-2">
    <div class="card">
      <div class="flex items-center gap-4 text-xs mb-1.5">
        <span class="text-zinc-500">SSH</span>
        <span class="text-red-400">invalid-user:{{ sshAttacks.invalidUsers }}</span>
        <span v-if="sshAttacks.failedPasswords" class="text-red-500">failed-pw:{{ sshAttacks.failedPasswords }}</span>
        <span class="text-zinc-600">probes:{{ sshAttacks.probes }}</span>
      </div>
      <div class="flex gap-2 text-xs flex-wrap items-center">
        <span class="text-zinc-600">IPs ({{ sshAttacks.topIPs.length }}):</span>
        <ExpandableList :items="sshAttacks.topIPs" :limit="5">
          <template #default="{ item: [ip, count] }">
            <span class="text-zinc-500"
              ><Ip :ip="ip" bannable /> <span class="text-red-400">{{ count }}</span></span
            >
          </template>
        </ExpandableList>
      </div>
      <div class="flex gap-2 text-xs flex-wrap mt-1 items-center">
        <span class="text-zinc-600">users ({{ sshAttacks.topUsers.length }}):</span>
        <ExpandableList :items="sshAttacks.topUsers" :limit="8">
          <template #default="{ item: [user, count] }">
            <span class="text-zinc-500"
              ><span :class="user === 'root' ? 'text-red-400' : 'text-amber-400'">{{ user }}</span> <span class="text-zinc-600">{{ count }}</span></span
            >
          </template>
        </ExpandableList>
      </div>
    </div>

    <div v-if="sshAttacks.signIns.length" class="card overflow-x-auto">
      <div class="text-zinc-500 mb-1">ACCEPTED SIGN-INS ({{ sshAttacks.signIns.length }})</div>
      <table class="data">
        <thead>
          <tr>
            <th>LAST</th>
            <th>ADDRESS</th>
            <th>USER</th>
            <th>KEY</th>
            <th class="text-right">TIMES</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in sshAttacks.signIns" :key="s.ip + s.user + s.key" class="row-hover">
            <td class="text-zinc-600 whitespace-nowrap" :title="s.last">{{ timeAgo(s.last) }}</td>
            <td class="text-emerald-400"><Ip :ip="s.ip" /></td>
            <td class="text-zinc-300">{{ s.user }}</td>
            <td class="text-zinc-500">{{ s.key || s.method }}</td>
            <td class="text-right text-zinc-400">{{ s.count }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="sshAttacks.recent?.length" class="overflow-x-auto">
      <table class="data">
        <thead>
          <tr>
            <th>AGE</th>
            <th>IP</th>
            <th>USER</th>
            <th>TYPE</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(a, i) in sshAttacks.recent" :key="i" class="row-hover">
            <td class="text-zinc-600 whitespace-nowrap" :title="a.time">{{ timeAgo(a.time) }}</td>
            <td class="text-zinc-400"><Ip :ip="a.ip" bannable /></td>
            <td :class="a.user === 'root' ? 'text-red-400' : 'text-amber-400'">{{ a.user }}</td>
            <td class="text-zinc-500">{{ a.type }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
