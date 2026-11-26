import { openSync, readSync } from "fs";

declare var self: Worker;

const fd = openSync("/proc/thread-self/schedstat", "r");
const buf = Buffer.alloc(128);
const queued = () => Number(buf.toString("latin1", 0, readSync(fd, buf, 0, buf.length, 0)).split(" ")[1]);

self.onmessage = ({ data }: MessageEvent<{ ms: number; pauseNs: number }>) => {
  let lost = 0;
  let longest = 0;
  let waited = queued();
  const start = Bun.nanoseconds();
  const end = start + data.ms * 1e6;
  let last = start;
  while (last < end) {
    const now = Bun.nanoseconds();
    if (now - last <= data.pauseNs) {
      last = now;
      continue;
    }
    const w = queued();
    const pause = now - last - (w - waited);
    waited = w;
    if (pause > data.pauseNs) {
      lost += pause;
      longest = Math.max(longest, pause);
    }
    last = Bun.nanoseconds();
  }
  postMessage({ percent: (lost / (last - start)) * 100, longestMs: longest / 1e6 });
};
