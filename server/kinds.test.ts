import { expect, test } from "bun:test";
import { decodeRelease } from "./helm";
import { KINDS, listPath, objectPath, ownerKind, resolve } from "./kinds";

test("an object's address follows its kind: core or grouped, in a namespace or cluster-wide", () => {
  expect(objectPath(KINDS.pod, "ns", "web")).toBe("/api/v1/namespaces/ns/pods/web");
  expect(objectPath(KINDS.ingress, "ns", "site")).toBe("/apis/networking.k8s.io/v1/namespaces/ns/ingresses/site");
  expect(objectPath(KINDS.node, "", "box")).toBe("/api/v1/nodes/box");
  expect(listPath(KINDS.hpa)).toBe("/apis/autoscaling/v2/horizontalpodautoscalers");
  expect(() => objectPath(KINDS.pod, "", "web")).toThrow("a namespace");
  expect(() => objectPath(KINDS.node, "", "")).toThrow("a name is needed");
});

test("a kind Lens was never told about is refused unless it is the name of a custom resource", async () => {
  expect(await resolve("deployment")).toBe(KINDS.deployment);
  await expect(resolve("constructor")).rejects.toThrow("Lens does not know the kind constructor");
  await expect(resolve("../../secrets")).rejects.toThrow("Lens does not know the kind");
});

test("an owner Lens can list is named by its kind, any other owner is not", () => {
  expect(ownerKind({ metadata: { ownerReferences: [{ kind: "ReplicaSet", name: "web-abc" }] } })).toEqual({ kind: "replicaset", name: "web-abc" });
  expect(ownerKind({ metadata: { ownerReferences: [{ kind: "Rollout", name: "x" }] } })).toBeNull();
  expect(ownerKind({ metadata: {} })).toBeNull();
});

test("a Helm release is read out of its secret", () => {
  const release = { name: "web", version: 3, chart: { metadata: { name: "nginx", version: "1.2.3" } } };
  const stored = Buffer.from(Buffer.from(Bun.gzipSync(Buffer.from(JSON.stringify(release)))).toString("base64")).toString("base64");
  expect(decodeRelease(stored)).toEqual(release);
});
