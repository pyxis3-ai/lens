<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { ref } from "vue";
import { security, nginxStats, loadAttacks, loadSSH } from "../lib/ws";
import SecurityPanel from "./SecurityPanel.vue";
import NginxPanel from "./NginxPanel.vue";
import AttackLog from "./AttackLog.vue";
import SSHPanel from "./SSHPanel.vue";
import Failed from "./Failed.vue";

const VIEWS = ["fail2ban", "traffic", "attacks", "ssh"] as const;
const view = ref<(typeof VIEWS)[number]>("fail2ban");
</script>

<template>
  <div>
    <div class="flex items-center gap-1 mb-2">
      <button v-for="t in VIEWS" :key="t" @click="view = t" :class="{ 'tab-on': view === t }" class="tab">
        {{ t }}
      </button>
      <button @click="(loadAttacks(), loadSSH())" class="icon-btn ml-auto" title="Refresh"><RefreshCw :size="13" /></button>
    </div>
    <Failed :of="['attacks', 'SSH sign-ins', 'bans', 'where addresses are from']" />
    <SecurityPanel v-if="view === 'fail2ban'" :data="security" />
    <NginxPanel v-else-if="view === 'traffic'" :data="nginxStats" />
    <AttackLog v-else-if="view === 'attacks'" />
    <SSHPanel v-else />
  </div>
</template>
