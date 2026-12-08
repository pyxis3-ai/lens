<script setup lang="ts">
import { computed, ref } from "vue";
import { attackStats, security, nginxStats, sshAttacks } from "../lib/ws";
import SecurityPanel from "./SecurityPanel.vue";
import NginxPanel from "./NginxPanel.vue";
import AttackLog from "./AttackLog.vue";
import SSHPanel from "./SSHPanel.vue";
import Failed from "./Failed.vue";

const VIEWS = ["fail2ban", "traffic", "attacks", "ssh"] as const;
const view = ref<(typeof VIEWS)[number]>("fail2ban");
const counts = computed(() => ({
  fail2ban: [security.value?.totalBanned, "Addresses banned now"],
  traffic: [Object.entries(nginxStats.value?.byStatus ?? {}).reduce((n, [status, hits]) => n + (Number(status) >= 500 ? hits : 0), 0), "Requests answered with a server error"],
  attacks: [attackStats.value?.last1h, "Attacks in the last hour"],
  ssh: [sshAttacks.value && sshAttacks.value.invalidUsers + sshAttacks.value.failedPasswords, "Failed SSH sign-ins"],
}));
</script>

<template>
  <div>
    <div class="strip gap-1 mb-2">
      <button v-for="t in VIEWS" :key="t" @click="view = t" :class="{ 'tab-on': view === t }" class="tab">
        {{ t }}<span v-if="counts[t][0]" class="text-amber-400" :title="String(counts[t][1])">{{ counts[t][0] }}</span>
      </button>
    </div>
    <Failed :of="['attacks', 'SSH sign-ins', 'bans', 'where addresses are from']" />
    <SecurityPanel v-if="view === 'fail2ban'" :data="security" />
    <NginxPanel v-else-if="view === 'traffic'" :data="nginxStats" />
    <AttackLog v-else-if="view === 'attacks'" />
    <SSHPanel v-else />
  </div>
</template>
