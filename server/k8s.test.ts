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

test("a list Kubernetes refuses is an error that says why, not an empty list", async () => {
  const realFetch = globalThis.fetch;
  const tokenPath = config.k8sTokenPath;
  config.k8sTokenPath = import.meta.path;
  globalThis.fetch = (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch;
  try {
    await expect(k8s.deployments()).rejects.toThrow("Kubernetes answered 403 for /apis/apps/v1/deployments");
    expect(await k8sGet("/api/v1/pods")).toBeNull();
  } finally {
    globalThis.fetch = realFetch;
    config.k8sTokenPath = tokenPath;
  }
});
