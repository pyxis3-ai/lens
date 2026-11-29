import { expect, test } from "bun:test";
import { answering, probeTargets } from "./health";

test("a planned 503 with Retry-After counts as answering, a bare server error does not", () => {
  expect(answering(new Response(null, { status: 503, headers: { "retry-after": "1800" } }))).toBe(true);
  expect(answering(new Response(null, { status: 503 }))).toBe(false);
  expect(answering(new Response(null, { status: 502 }))).toBe(false);
  expect(answering(new Response(null, { status: 404 }))).toBe(true);
});

test("wildcard hosts are not probed, and a host takes the first health path that is not /", () => {
  const targets = probeTargets([
    { namespace: "a", hosts: ["*.example.test", "app.example.test"], healthPath: "/" },
    { namespace: "b", hosts: ["app.example.test"], healthPath: "/health" },
  ]);
  expect([...targets]).toEqual([["app.example.test", { namespace: "a", path: "/health" }]]);
});
