import { afterEach, expect, setSystemTime, test } from "bun:test";
import { store } from "./db";
import { getThresholds, stealCondition, updateThreshold } from "./monitoring";

afterEach(() => setSystemTime());

test("the live figure averages the window's samples and keeps its longest pause", () => {
  setSystemTime(new Date("2026-11-26T10:00:00Z"));
  expect(store.stealSince(Date.now() - 600_000)).toBeNull();
  store.saveSteal(10, 4.2);
  setSystemTime(new Date("2026-11-26T10:01:00Z"));
  store.saveSteal(16, 80.44);
  expect(store.stealSince(Date.now() - 600_000)).toEqual({ percent: 13, longestMs: 80.4, samples: 2 });
  setSystemTime(new Date("2026-11-26T10:10:30Z"));
  expect(store.stealSince(Date.now() - 600_000)).toEqual({ percent: 16, longestMs: 80.4, samples: 1 });
});

test("history groups samples into buckets sized to the range", () => {
  setSystemTime(new Date("2026-11-27T10:00:00Z"));
  store.saveSteal(4, 2);
  setSystemTime(new Date("2026-11-27T10:05:00Z"));
  store.saveSteal(8, 30);
  setSystemTime(new Date("2026-11-27T10:12:00Z"));
  store.saveSteal(20, 5);
  const { hours, bucket, points } = store.stealHistory(24);
  expect([hours, bucket]).toEqual([24, 600]);
  expect(points).toEqual([
    { ts: Date.parse("2026-11-27T10:00:00Z") / 1000, percent: 6, longestMs: 30 },
    { ts: Date.parse("2026-11-27T10:10:00Z") / 1000, percent: 20, longestMs: 5 },
  ]);
});

test("the node condition turns True above the warning level and dates only real transitions", () => {
  const high = stealCondition({ percent: 13.2, longestMs: 80, samples: 10 }, 10, "False", "T1");
  expect(high).toEqual({
    type: "CPUSteal",
    status: "True",
    reason: "HypervisorStealHigh",
    message: "The hypervisor took 13.2% of CPU time over the last 10 min; longest pause 80 ms",
    lastHeartbeatTime: "T1",
    lastTransitionTime: "T1",
  });
  expect(stealCondition({ percent: 14, longestMs: 60, samples: 10 }, 10, "True", "T2")).not.toHaveProperty("lastTransitionTime");
  const low = stealCondition({ percent: 3, longestMs: 6, samples: 10 }, 10, "True", "T3");
  expect([low.status, low.reason, low.lastTransitionTime]).toEqual(["False", "HypervisorStealNormal", "T3"]);
});

test("thresholds keep values above 100, which load uses, and floor bad input at 0", () => {
  expect(updateThreshold("load", "250", 500)).toEqual({ ok: true });
  expect(getThresholds().load).toEqual({ warn: 250, crit: 500 });
  updateThreshold("steal", -5, "x");
  expect(getThresholds().steal).toEqual({ warn: 0, crit: 0 });
  expect(updateThreshold("nope", 1, 2)).toEqual({ ok: false, error: "no such threshold" });
});
