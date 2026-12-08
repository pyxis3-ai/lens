<script setup lang="ts">
import { RefreshCw, Trash2 } from "@lucide/vue";
import { computed, onMounted, onUnmounted } from "vue";
import { diskReport, loadDisk, postJson, system } from "../lib/ws";
import { barColor, formatBytes, timeAgo } from "../lib/formatters";
import { act, approve, ui } from "../lib/ui";
import Failed from "./Failed.vue";

const sum = (items: { bytes: number | null }[]) => items.reduce((s, i) => s + (i.bytes ?? 0), 0);
const volumeBytes = computed(() => sum(diskReport.value?.volumes ?? []));
const unused = computed(() => (diskReport.value?.images ?? []).filter((i) => !i.used));
const ago = (time: string | null) => (time ? `${timeAgo(time)} ago` : "never");
const backupRows = computed(() => {
  const b = diskReport.value!.backups!;
  return [
    ["schedule", b.schedule ? `${b.schedule} (${b.cronJob})` : `${b.cronJob} not found`, !b.schedule],
    ["state", b.suspended ? "switched off (suspended)" : "on", b.suspended],
    ["last run", ago(b.lastRun), !b.lastRun],
    ["last successful run", ago(b.lastSuccess), !b.lastSuccess],
    ["snapshots kept", b.snapshots, !b.snapshots],
    ["newest snapshot", b.newest ?? "none", !b.newest],
    ["size", b.bytes === null ? "-" : formatBytes(b.bytes), false],
  ] as const;
});
const label = (image: { names: string[]; refs: string[] }) => image.names.join(", ") || image.refs[0].replace(/^docker\.io\/(library\/)?/, "").replace(/@?sha256:(.{12}).*/, " (untagged, $1)");

async function rescan() {
  if (await act("Measuring the disk again", () => postJson("/api/disk/scan", {}), true)) await loadDisk();
}

async function removeUnused() {
  const list = unused.value.map((i) => `${formatBytes(i.bytes).padStart(9)}  ${label(i)}`).join("\n");
  if (!(await approve(`Remove ${unused.value.length} images that no pod, deployment, stateful set, daemon set, cron job or job uses (${formatBytes(sum(unused.value))})?`, list))) return;
  if (await act("Removing unused images", () => postJson("/api/disk/prune", {}))) await loadDisk();
}

let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  loadDisk();
  timer = setInterval(() => diskReport.value?.scanning && loadDisk(), 3000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <Failed :of="['disk']" />
  <div v-if="diskReport" class="space-y-2">
    <div class="card flex items-center gap-4 flex-wrap">
      <span class="text-zinc-500">DISK</span>
      <template v-if="system">
        <div class="h-3 bg-zinc-800 rounded-sm w-40 overflow-hidden"><div :class="barColor(system.disk.percent, 70, 90)" class="h-full" :style="{ width: system.disk.percent + '%' }" /></div>
        <span class="text-zinc-300">{{ formatBytes(system.disk.used) }} of {{ formatBytes(system.disk.total) }}</span>
        <span class="text-zinc-500"
          >free <span class="text-zinc-300">{{ formatBytes(system.disk.free) }}</span></span
        >
        <template v-if="diskReport.available && !diskReport.scanning">
          <span class="text-zinc-500"
            >volumes <span class="text-zinc-300">{{ formatBytes(volumeBytes) }}</span></span
          >
          <span class="text-zinc-500"
            >everything else <span class="text-zinc-300">{{ formatBytes(Math.max(system.disk.used - volumeBytes, 0)) }}</span></span
          >
        </template>
      </template>
      <span v-if="diskReport.error" class="text-red-400">{{ diskReport.error }}</span>
      <template v-if="diskReport.available">
        <span class="text-zinc-600 ml-auto" :class="diskReport.scanning && 'animate-pulse'">{{
          diskReport.scanning ? "measuring..." : diskReport.scannedAt ? `measured ${timeAgo(new Date(diskReport.scannedAt).toISOString())} ago` : ""
        }}</span>
        <button class="icon-btn" title="Measure again" @click="rescan"><RefreshCw :size="13" /></button>
      </template>
    </div>
    <div v-if="diskReport.available" class="grid grid-cols-1 xl:grid-cols-2 gap-2 items-start">
      <div class="card overflow-x-auto">
        <div class="text-zinc-500 mb-1">VOLUMES ({{ diskReport.volumes?.length ?? 0 }})</div>
        <table class="data">
          <thead>
            <tr>
              <th>NS</th>
              <th>CLAIM</th>
              <th class="text-right">USED</th>
              <th class="text-right">REQUESTED</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in diskReport.volumes" :key="v.path" class="row-hover" :title="v.path">
              <td class="text-zinc-500">{{ v.namespace }}</td>
              <td class="text-zinc-300">{{ v.claim }}</td>
              <td class="text-right" :class="v.bytes !== null && v.bytes > v.capacity ? 'text-amber-400' : 'text-zinc-300'">{{ v.bytes === null ? "-" : formatBytes(v.bytes) }}</td>
              <td class="text-right text-zinc-600">{{ formatBytes(v.capacity) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card overflow-x-auto">
        <div class="flex items-center gap-3 mb-1">
          <span class="text-zinc-500">IMAGES ({{ diskReport.images?.length ?? 0 }})</span>
          <span class="text-zinc-600">download size; unpacked they take more</span>
          <button v-if="unused.length" class="ml-auto text-zinc-400 hover:text-red-400" @click="removeUnused">
            <Trash2 :size="12" /> remove {{ unused.length }} unused ({{ formatBytes(sum(unused)) }})
          </button>
        </div>
        <table class="data">
          <thead>
            <tr>
              <th>IMAGE</th>
              <th>STATE</th>
              <th class="text-right">SIZE</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in diskReport.images" :key="i.digest" class="row-hover">
              <td class="text-zinc-300 max-w-md truncate" :title="label(i)">{{ label(i) }}</td>
              <td :class="i.used ? 'text-zinc-600' : 'text-amber-400'">{{ i.used ? "in use" : "unused" }}</td>
              <td class="text-right text-zinc-300">{{ formatBytes(i.bytes) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card overflow-x-auto">
        <div class="flex items-center gap-3 mb-1">
          <span class="text-zinc-500">BIGGEST FILES AND FOLDERS OUTSIDE THE VOLUMES</span>
        </div>
        <table class="data">
          <thead>
            <tr>
              <th>PATH</th>
              <th class="text-right">SIZE</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in diskReport.folders" :key="f.path + f.own" class="row-hover">
              <td class="text-zinc-300">{{ f.path }}<span v-if="f.own" class="text-zinc-600 ml-1.5">what is directly inside, not listed below</span></td>
              <td class="text-right text-zinc-300">{{ formatBytes(f.bytes) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="diskReport.backups" class="card">
        <div class="text-zinc-500 mb-1">BACKUPS</div>
        <div v-for="[name, value, warn] in backupRows" :key="name" class="kv">
          <span>{{ name }}</span><span :class="warn && '!text-amber-400'">{{ value }}</span>
        </div>
      </div>
    </div>
  </div>
  <div v-else-if="!ui.failures.disk" class="text-zinc-600 animate-pulse">loading...</div>
</template>
