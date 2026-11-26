import { existsSync } from "fs";
import { config } from "./config";
import { store } from "./db";
import type { Steal } from "../src/lib/types";

const worker = existsSync("/proc/thread-self/schedstat") ? new Worker(new URL("./steal-probe.ts", import.meta.url).href) : null;
let current: Steal | null = null;

export const steal = {
  current: () => current,

  async sample(): Promise<Steal | null> {
    if (!worker) return null;
    const s = await new Promise<{ percent: number; longestMs: number }>((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ ms: config.stealSampleMs, pauseNs: config.stealPauseNs });
    });
    store.saveSteal(s.percent, s.longestMs);
    return (current = store.stealSince(Date.now() - config.stealWindow));
  },
};
