<script setup lang="ts">
import { ref } from "vue";
import { attacks, attackStats } from "../lib/ws";
import { httpStatusColor, timeAgo } from "../lib/formatters";
import ExpandableList from "./ExpandableList.vue";

const expandedRow = ref(-1);
</script>

<template>
  <div>
    <div v-if="attackStats" class="flex gap-4 mb-2 text-xs flex-wrap">
      <span class="text-zinc-500">ATTACKS</span>
      <span class="text-zinc-400"
        >1h:<span class="text-amber-400">{{ attackStats.last1h }}</span></span
      >
      <span class="text-zinc-400"
        >24h:<span class="text-amber-400">{{ attackStats.last24h }}</span></span
      >
    </div>

    <div v-if="attackStats?.topIPs?.length" class="flex gap-3 mb-2 text-xs flex-wrap items-center">
      <span class="text-zinc-600">top:</span>
      <ExpandableList :items="attackStats.topIPs" :limit="5">
        <template #default="{ item }">
          <span class="text-zinc-500"
            >{{ item.ip }} <span class="text-red-400">{{ item.c }}</span></span
          >
        </template>
      </ExpandableList>
    </div>

    <div v-if="attacks.length" class="overflow-x-auto">
      <table class="data">
        <thead>
          <tr>
            <th>AGE</th>
            <th>IP</th>
            <th>ST</th>
            <th>METHOD</th>
            <th>HOST</th>
            <th>URI</th>
            <th>UA</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="(a, i) in attacks" :key="i">
            <tr class="cursor-pointer" :class="expandedRow === i ? 'bg-zinc-800/30' : 'row-hover'" @click="expandedRow = expandedRow === i ? -1 : i">
              <td class="text-zinc-600 whitespace-nowrap" :title="a.time">{{ timeAgo(a.time) }}</td>
              <td class="text-zinc-400">{{ a.ip }}</td>
              <td :class="httpStatusColor(a.status)">{{ a.status }}</td>
              <td class="text-zinc-500">{{ a.method }}</td>
              <td class="text-zinc-500 max-w-28 truncate">{{ a.host }}</td>
              <td class="text-zinc-400 max-w-44 truncate">{{ a.uri }}</td>
              <td class="text-zinc-600 max-w-40 truncate">{{ a.ua || "-" }}</td>
            </tr>
            <tr v-if="expandedRow === i" class="bg-zinc-900/30">
              <td colspan="7" class="px-4 py-1.5 text-xs space-y-0.5">
                <div>
                  <span class="text-zinc-600">host:</span> <span class="text-zinc-400">{{ a.host }}</span>
                </div>
                <div>
                  <span class="text-zinc-600">uri:</span> <span class="text-zinc-400 break-all">{{ a.uri }}</span>
                </div>
                <div>
                  <span class="text-zinc-600">ua:</span> <span class="text-zinc-400 break-all">{{ a.ua || "-" }}</span>
                </div>
                <div>
                  <span class="text-zinc-600">time:</span> <span class="text-zinc-400">{{ a.time }}</span>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <div v-else class="text-zinc-600 text-xs">no attacks</div>
  </div>
</template>
