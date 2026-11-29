import { expect, test } from "bun:test";
import { answering, probeTargets } from "./health";

test("a planned 503 with Retry-After counts as answering, a bare server error does not", () => {
  expect(answering(new Response(null, { status: 503, headers: { "retry-after": "1800" } }))).toBe(true);
  expect(answering(new Response(null, { status: 503 }))).toBe(false);
  expect(answering(new Response(null, { status: 502 }))).toBe(false);
  expect(answering(new Response(null, { status: 404 }))).toBe(true);
});

test("wildcard hosts are not probed, a host takes the first health path that is not /, and its app is the backend serving that path", () => {
  const targets = probeTargets([
    { namespace: "edge", hosts: ["*.example.test", "app.example.test"], healthPath: "/", routes: [] },
    {
      namespace: "a",
      hosts: ["app.example.test"],
      healthPath: "/health",
      routes: [
        { host: "app.example.test", path: "/", service: "web", port: 80 },
        { host: "app.example.test", path: "/ws", service: "socket", port: 81 },
        { host: "app.example.test", path: "/health", service: "api", port: 8000 },
      ],
    },
    { namespace: "b", hosts: ["bare.example.test"], healthPath: "/", routes: [] },
  ]);
  expect([...targets]).toEqual([
    ["app.example.test", { namespace: "a", path: "/health", backend: "http://api.a.svc.cluster.local:8000" }],
    ["bare.example.test", { namespace: "b", path: "/" }],
  ]);
});
