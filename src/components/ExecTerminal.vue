<script setup lang="ts">
import { ref, watch, onUnmounted, nextTick } from "vue";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

const props = defineProps<{ path: string }>();
const termEl = ref<HTMLElement | null>(null);
let terminal: Terminal | null = null;
let ws: WebSocket | null = null;
let resizeObserver: ResizeObserver | null = null;

const COLORS = { black: "#18181b", red: "#f87171", green: "#34d399", yellow: "#fbbf24", blue: "#60a5fa", magenta: "#c084fc", cyan: "#22d3ee", white: "#d4d4d8" };
const BRIGHT = {
  brightBlack: "#52525b",
  brightRed: "#fca5a5",
  brightGreen: "#6ee7b7",
  brightYellow: "#fde68a",
  brightBlue: "#93c5fd",
  brightMagenta: "#d8b4fe",
  brightCyan: "#67e8f9",
  brightWhite: "#fafafa",
};
const THEME = { background: "#09090b", foreground: "#d4d4d8", cursor: "#10b981", selectionBackground: "#10b98133", ...COLORS, ...BRIGHT };

function connect() {
  cleanup();
  const term = (terminal = new Terminal({ cursorBlink: true, fontSize: 12, fontFamily: "'JetBrains Mono', monospace", theme: THEME }));
  const fitAddon = new FitAddon();
  term.loadAddon(fitAddon);

  nextTick(() => {
    if (!termEl.value || terminal !== term) return;
    term.open(termEl.value);
    fitAddon.fit();
    resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {}
    });
    resizeObserver.observe(termEl.value);

    const socket = (ws = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${props.path}`));
    const send = (data: string) => socket.readyState === WebSocket.OPEN && socket.send(data);
    const resize = () => send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
    term.onResize(resize);
    term.onData(send);
    socket.onopen = resize;
    socket.onmessage = (e) => term.write(e.data);
    socket.onclose = () => term.write("\r\n\x1b[90m[disconnected]\x1b[0m\r\n");
    socket.onerror = () => term.write("\r\n\x1b[31m[connection error]\x1b[0m\r\n");
    term.focus();
  });
}

function cleanup() {
  resizeObserver?.disconnect();
  ws?.close();
  terminal?.dispose();
  resizeObserver = ws = terminal = null;
}

watch(() => props.path, connect, { immediate: true });
onUnmounted(cleanup);
</script>

<template>
  <div class="h-full overflow-hidden">
    <div ref="termEl" class="h-full overflow-hidden" />
  </div>
</template>
