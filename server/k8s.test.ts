import { expect, test } from "bun:test";
import { config } from "./config";
import { k8s, k8sGet, parseMem } from "./k8s";

test("memory quantities are read in bytes whatever unit Kubernetes writes them in", () => {
  expect(parseMem("70Mi")).toBe(70 * 1048576);
  expect(parseMem("30M")).toBe(30e6);
  expect(parseMem("1.5Gi")).toBe(1.5 * 1073741824);
  expect(parseMem("512k")).toBe(512e3);
  expect(parseMem("2G")).toBe(2e9);
  expect(parseMem("129e6")).toBe(129e6);
  expect(parseMem("1048576")).toBe(1048576);
  expect(parseMem("")).toBe(0);
});

async function withKubernetes(answer: (path: string) => Response, run: () => Promise<void>) {
  const realFetch = globalThis.fetch;
  const tokenPath = config.k8sTokenPath;
  config.k8sTokenPath = import.meta.path;
  globalThis.fetch = (async (url: string) => answer(url.slice(config.k8sApi.length))) as unknown as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
    config.k8sTokenPath = tokenPath;
  }
}

test("a list Kubernetes refuses is an error that says why, not an empty list", () =>
  withKubernetes(
    () => new Response("{}", { status: 403 }),
    async () => {
      await expect(k8s.deployments()).rejects.toThrow("Kubernetes answered 403 for /apis/apps/v1/deployments");
      expect(await k8sGet("/api/v1/pods")).toBeNull();
    },
  ));

test("after a reset a pod shows only the restarts that came later, and a replaced pod starts from its own count", () => {
  let uid = "a";
  let restartCount = 3;
  const pod = () => ({
    metadata: { uid, namespace: "ns", name: "web", creationTimestamp: "2026-12-08T00:00:00Z" },
    spec: { containers: [{ name: "app", image: "app:1" }] },
    status: { phase: "Running", containerStatuses: [{ name: "app", ready: true, restartCount, state: { running: {} } }] },
  });
  const shown = async () => {
    const [p] = await k8s.pods();
    return [p.restarts, p.containers[0].restarts];
  };
  return withKubernetes(
    (path) => (path === "/api/v1/pods" ? Response.json({ items: [pod()] }) : new Response("{}", { status: 404 })),
    async () => {
      expect(await shown()).toEqual([3, 3]);
      expect(await k8s.resetRestarts()).toEqual({ ok: true });
      expect(await shown()).toEqual([0, 0]);
      restartCount = 4;
      expect(await shown()).toEqual([1, 1]);
      uid = "b";
      restartCount = 2;
      expect(await shown()).toEqual([2, 2]);
    },
  );
});
