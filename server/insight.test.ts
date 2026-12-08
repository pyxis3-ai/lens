import { expect, test } from "bun:test";
import { podRefs, scan, usedBy, xray } from "./insight";

const container = (name: string, extra: object = {}) => ({
  name,
  image: `${name}:1.0`,
  resources: { limits: { memory: "1Gi" }, requests: { cpu: "10m" } },
  readinessProbe: {},
  livenessProbe: {},
  ...extra,
});
const pod = (name: string, spec: object = {}, owner?: { kind: string; name: string }, ready = true, labels: Record<string, string> = {}) => ({
  metadata: { namespace: "ns", name, labels, ownerReferences: owner && [owner] },
  spec: { containers: [container("app")], ...spec },
  status: { phase: "Running", containerStatuses: [{ name: "app", ready }] },
});
const named = (name: string, rest: object = {}) => ({ metadata: { namespace: "ns", name }, spec: {}, status: {}, ...rest });
const EMPTY = { pods: [], deployments: [], statefulsets: [], daemonsets: [], services: [], ingresses: [], configmaps: [], secrets: [], pvcs: [], jobs: [], cronjobs: [] };

const wired = pod("web", {
  serviceAccountName: "runner",
  imagePullSecrets: [{ name: "registry" }],
  volumes: [{ secret: { secretName: "tls" } }, { configMap: { name: "site" } }, { persistentVolumeClaim: { claimName: "data" } }, { projected: { sources: [{ secret: { name: "token" } }] } }],
  containers: [container("app", { env: [{ valueFrom: { secretKeyRef: { name: "db" } } }], envFrom: [{ configMapRef: { name: "env" } }] })],
});

test("everything a pod reads is found: volumes, projected sources, variables, pull secrets and its service account", () => {
  expect(
    podRefs(wired.spec)
      .map((r) => `${r.kind}/${r.name}`)
      .sort(),
  ).toEqual(["configmap/env", "configmap/site", "pvc/data", "secret/db", "secret/registry", "secret/tls", "secret/token", "serviceaccount/runner"]);
  expect(usedBy([wired, pod("other")], "secret", "db")).toEqual(["web"]);
  expect(usedBy([wired], "secret", "site")).toEqual([]);
});

test("the tree runs from a deployment through its pods to their containers and what they read, and a broken pod marks its deployment", () => {
  const replicaSet = { metadata: { namespace: "ns", name: "web-abc", ownerReferences: [{ kind: "Deployment", name: "web" }] } };
  const tree = xray(
    [pod("web-abc-1", { volumes: [{ secret: { secretName: "tls" } }] }, { kind: "ReplicaSet", name: "web-abc" }), pod("web-abc-2", {}, { kind: "ReplicaSet", name: "web-abc" }, false), pod("loose")],
    [replicaSet],
  );
  expect(tree.map((b) => `${b.kind}/${b.name}:${b.ok}`)).toEqual(["pod/loose:true", "deployment/web:false"]);
  expect(tree[1].children.map((b) => b.name)).toEqual(["web-abc-1", "web-abc-2"]);
  expect(tree[1].children[0].children.map((b) => `${b.kind}/${b.name}`)).toEqual(["container/app", "secret/tls"]);
});

test("the scan reports what is broken, risky or unused, worst first, and stays silent about what is fine", () => {
  const found = scan({
    ...EMPTY,
    pods: [
      pod("good", { volumes: [{ configMap: { name: "used" } }] }, { kind: "ReplicaSet", name: "good-1" }, true, { app: "good" }),
      pod("bare", { containers: [{ name: "app", image: "nginx", securityContext: { privileged: true } }] }, undefined, false),
    ],
    deployments: [named("half", { spec: { replicas: 2 }, status: { readyReplicas: 1 } }), named("off", { spec: { replicas: 0 } })],
    services: [named("good", { spec: { selector: { app: "good" } } }), named("orphan", { spec: { selector: { app: "gone" } } })],
    ingresses: [
      named("site", {
        spec: { tls: [{ secretName: "cert" }, { secretName: "missing" }], rules: [{ host: "a.example", http: { paths: [{ path: "/", backend: { service: { name: "nowhere" } } }] } }] },
      }),
    ],
    configmaps: [named("used"), named("stale"), named("kube-root-ca.crt")],
    secrets: [named("cert", { type: "kubernetes.io/tls" }), named("old", { type: "Opaque" }), named("sh.helm.release.v1.x.v1", { type: "helm.sh/release.v1" })],
    pvcs: [named("lost", { status: { phase: "Pending" } }), named("spare", { status: { phase: "Bound" } })],
    jobs: [named("broken", { status: { conditions: [{ type: "Failed", status: "True" }] } })],
    cronjobs: [named("paused", { spec: { suspend: true } })],
  }).map((f) => `${f.level} ${f.kind}/${f.name} ${f.message}`);
  expect(found).toEqual([
    "error pod/bare is running but not ready: app",
    "error deployment/half has 1 of 2 replicas ready",
    "error pvc/lost is Pending",
    "error ingress/site names the TLS secret missing, which does not exist",
    "error ingress/site routes a.example/ to the service nowhere, which does not exist",
    "warning pod/bare is run by no controller, so nothing brings it back when it is deleted",
    "warning pod/bare container app runs privileged",
    "warning pod/bare container app has no memory limit",
    "warning pod/bare container app runs nginx, a tag that moves",
    "warning job/broken failed",
    "warning service/orphan selects no pod",
    "info pod/bare container app requests no CPU or memory",
    "info pod/bare container app has no readiness probe",
    "info pod/bare container app has no liveness probe",
    "info deployment/off is scaled to zero",
    "info secret/old is used by no pod or ingress",
    "info cronjob/paused is suspended",
    "info pvc/spare is mounted by no pod",
    "info configmap/stale is used by no pod",
  ]);
});
