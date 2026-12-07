import { expect, test } from "bun:test";
import { parseBlocks } from "./nginx";

const line = JSON.stringify({
  transaction: {
    client_ip: "1.2.3.4",
    time_stamp: "Mon Dec  7 23:54:47 2026",
    request: { method: "GET", uri: "/?q=x" },
    response: { http_code: 403 },
    messages: [
      { message: "XSS Attack Detected via libinjection", details: { ruleId: "941100", data: "Matched Data: <script>" } },
      { message: "Inbound Anomaly Score Exceeded (Total Score: 55)", details: { ruleId: "949110", data: "" } },
    ],
  },
});

test("a firewall record gives the rules a request tripped, keyed by address and second", () => {
  const blocks = parseBlocks([line, '{"status":200}', "not json"]);
  expect(blocks.get(`1.2.3.4|${Date.UTC(2026, 11, 7, 23, 54, 47) / 1000}`)).toEqual([
    { id: "941100", message: "XSS Attack Detected via libinjection", data: "Matched Data: <script>" },
    { id: "949110", message: "Inbound Anomaly Score Exceeded (Total Score: 55)", data: "" },
  ]);
});
