import { expect, test } from "bun:test";
import { parseLogHits } from "./logs";

test("a match in a node log file names its namespace, pod, container and run, newest first", () => {
  const hits = parseLogHits(
    [
      "/logs/pods/mail_mail-0_1f2e/mail/0.log:2026-12-08T01:00:00.1+01:00 stdout F first: with colon",
      "/logs/pods/kube-system_kube-proxy-x_9a/kube-proxy/2.log.20261207-1.gz:2026-12-08T02:00:00.5+01:00 stderr F second",
      "garbage",
    ].join("\n"),
  );
  expect(hits).toEqual([
    { time: "2026-12-08T02:00:00.5+01:00", namespace: "kube-system", pod: "kube-proxy-x", container: "kube-proxy", run: 2, line: "second" },
    { time: "2026-12-08T01:00:00.1+01:00", namespace: "mail", pod: "mail-0", container: "mail", run: 0, line: "first: with colon" },
  ]);
});
