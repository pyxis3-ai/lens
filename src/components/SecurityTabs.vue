<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { ref } from "vue";
import { security, nginxStats, loadAttacks, loadSSH } from "../lib/ws";
import SecurityPanel from "./SecurityPanel.vue";
import NginxPanel from "./NginxPanel.vue";
import AttackLog from "./AttackLog.vue";
import SSHPanel from "./SSHPanel.vue";

const VIEWS = ["fail2ban", "traffic", "attacks", "ssh"] as const;
const view = ref<(typeof VIEWS)[number]>("fail2ban");
</script>

<template>
  <div class="p-2">
    <div class="flex items-center gap-1 mb-2">
      <button v-for="t in VIEWS" :key="t" @click="view = t" :class="view === t ? 'bg-zinc-700 text-zinc-200' : 'text-zinc-500 hover:bg-zinc-800'" class="px-2 py-0.5 text-xs rounded transition-colors">
        {{ t }}
      </button>
      <button @click="(loadAttacks(), loadSSH())" class="text-xs text-zinc-600 hover:text-zinc-400 ml-auto" title="Refresh"><RefreshCw :size="13" /></button>
    </div>
    <SecurityPanel v-if="view === 'fail2ban'" :data="security" />
    <NginxPanel v-else-if="view === 'traffic'" :data="nginxStats" />
    <AttackLog v-else-if="view === 'attacks'" />
    <SSHPanel v-else />
  </div>
</template>
