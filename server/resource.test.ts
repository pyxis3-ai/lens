import { expect, test } from "bun:test";
import { editable } from "./resource";

test("what the cluster fills in is left out of an object offered for editing", () => {
  expect(
    editable({
      kind: "Deployment",
      metadata: { name: "a", namespace: "b", uid: "u", resourceVersion: "1", generation: 2, creationTimestamp: "t", managedFields: [{}], labels: { x: "y" } },
      spec: { replicas: 1 },
      status: { ready: 1 },
    }),
  ).toEqual({ kind: "Deployment", metadata: { name: "a", namespace: "b", labels: { x: "y" } }, spec: { replicas: 1 } });
});
