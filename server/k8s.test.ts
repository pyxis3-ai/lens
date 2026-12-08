import { expect, test } from "bun:test";
import { tmpdir } from "os";
import { config } from "./config";
import { k8s } from "./k8s";
import { k8sGet, parseMem } from "./kube";
import { resource } from "./resource";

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

async function withKubernetes(answer: (path: string, init?: any) => Response, run: () => Promise<void>) {
  const realFetch = globalThis.fetch;
  const tokenPath = config.k8sTokenPath;
  config.k8sTokenPath = `${tmpdir()}/lens-test-token`;
  await Bun.write(config.k8sTokenPath, "token");
  globalThis.fetch = (async (url: string, init: any) => answer(url.slice(config.k8sApi.length), init)) as unknown as typeof fetch;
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
      await expect(k8s.list("deployment")).rejects.toThrow("Kubernetes answered 403 for /apis/apps/v1/deployments");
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

function recording(objects: Record<string, unknown>, refuse: string[] = []) {
  const calls: { method: string; path: string; body: any; headers: Headers }[] = [];
  const answer = (path: string, init: any = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, path, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined, headers: new Headers(init.headers) });
    if (refuse.includes(path)) return Response.json({ message: "refused by a disruption budget" }, { status: 429 });
    return method === "GET" && !(path in objects) ? new Response("{}", { status: 404 }) : Response.json(objects[path] ?? {});
  };
  return { calls, answer, sent: () => calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`) };
}

test("draining a node cordons it, evicts what can move, leaves daemons and finished pods, and names what refused", () => {
  const on = (name: string, extra: object = {}) => ({ metadata: { namespace: "ns", name, ...extra }, status: { phase: "Running" } });
  const k = recording(
    {
      "/api/v1/pods?fieldSelector=spec.nodeName%3Dbox": {
        items: [on("web"), on("guarded"), on("agent", { ownerReferences: [{ kind: "DaemonSet" }] }), { ...on("done"), status: { phase: "Succeeded" } }],
      },
    },
    ["/api/v1/namespaces/ns/pods/guarded/eviction"],
  );
  return withKubernetes(k.answer, async () => {
    expect(await k8s.drain("box")).toEqual({ ok: false, evicted: 1, error: "ns/guarded: refused by a disruption budget" });
    expect(k.sent()).toEqual(["PATCH /api/v1/nodes/box", "POST /api/v1/namespaces/ns/pods/web/eviction", "POST /api/v1/namespaces/ns/pods/guarded/eviction"]);
    expect(k.calls[0].body).toEqual({ spec: { unschedulable: true } });
  });
});

test("a cronjob run started by hand is a job made from its template and owned by it", () => {
  const k = recording({
    "/apis/batch/v1/namespaces/ns/cronjobs/backup": { metadata: { namespace: "ns", name: "backup", uid: "u1" }, spec: { jobTemplate: { spec: { template: { spec: { containers: [] } } } } } },
  });
  return withKubernetes(k.answer, async () => {
    const res = await k8s.trigger("ns", "backup");
    const job = k.calls.at(-1)!;
    expect(res.ok).toBe(true);
    expect(`${job.method} ${job.path}`).toBe("POST /apis/batch/v1/namespaces/ns/jobs");
    expect(job.body.metadata.name).toMatch(/^backup-manual-\d+$/);
    expect(job.body.metadata.ownerReferences[0]).toMatchObject({ kind: "CronJob", name: "backup", uid: "u1" });
    expect(job.body.spec).toEqual({ template: { spec: { containers: [] } } });
  });
});

test("rolling back puts the replica set's pod template into its deployment and keeps the version it replaced", () => {
  const template = (image: string, hash: string) => ({ metadata: { labels: { app: "web", "pod-template-hash": hash } }, spec: { containers: [{ name: "app", image }] } });
  const k = recording({
    "/apis/apps/v1/namespaces/ns/replicasets/web-old": { metadata: { ownerReferences: [{ kind: "Deployment", name: "web" }] }, spec: { template: template("web:1", "old") } },
    "/apis/apps/v1/namespaces/ns/deployments/web": { metadata: { namespace: "ns", name: "web", resourceVersion: "9" }, spec: { replicas: 2, template: template("web:2", "new") }, status: {} },
  });
  return withKubernetes(k.answer, async () => {
    expect((await resource.rollback("ns", "web-old")).ok).toBe(true);
    const put = k.calls.at(-1)!;
    expect(`${put.method} ${put.path}`).toBe("PUT /apis/apps/v1/namespaces/ns/deployments/web");
    expect(put.body.spec).toEqual({ replicas: 2, template: { metadata: { labels: { app: "web" } }, spec: { containers: [{ name: "app", image: "web:1" }] } } });
    const [version] = resource.versions("/apis/apps/v1/namespaces/ns/deployments/web");
    expect((await resource.restore(version.id)).ok).toBe(true);
    expect(k.calls.at(-1)!.body.spec.template.spec.containers[0].image).toBe("web:2");
  });
});

const actions = recording({});
test("restart, scale and delete go to the right object, and a kind that cannot do it is refused", () =>
  withKubernetes(actions.answer, async () => {
    const k = actions;
    await k8s.restart("statefulset", "ns", "db");
    await k8s.scale("statefulset", "ns", "db", 3);
    await k8s.remove("pod", "ns", "web", true);
    await k8s.remove("clusterrole", "", "old", false);
    expect(k.sent()).toEqual([
      "PATCH /apis/apps/v1/namespaces/ns/statefulsets/db",
      "PATCH /apis/apps/v1/namespaces/ns/statefulsets/db/scale",
      "DELETE /api/v1/namespaces/ns/pods/web",
      "DELETE /apis/rbac.authorization.k8s.io/v1/clusterroles/old",
    ]);
    expect(k.calls[2].body).toEqual({ gracePeriodSeconds: 0 });
    expect(k.calls[3].body).toBeUndefined();
    expect(() => k8s.scale("daemonset", "ns", "agent", 1)).toThrow("that works on a deployment or a statefulset, not on a daemonset");
    await expect(k8s.remove("helm", "ns", "release", false)).rejects.toThrow("Lens only reads");
  }));

test("a forwarded request reaches the pod's port without the visitor's cookie or sign-in, and its page is sandboxed", () => {
  const k = recording({});
  return withKubernetes(
    (path, init) => (k.answer(path, init), new Response("<p>hi</p>", { headers: { "content-type": "text/html", "set-cookie": "a=b" } })),
    async () => {
      const res = await k8s.forward(
        new Request("http://lens/x", { headers: { cookie: "session=1", authorization: "Bearer mine", accept: "text/html" } }),
        "pod",
        "ns",
        "web",
        "8080",
        "/status?full=1",
      );
      expect(k.calls[0].path).toBe("/api/v1/namespaces/ns/pods/web:8080/proxy/status?full=1");
      expect(k.calls[0].headers.get("cookie")).toBeNull();
      expect(k.calls[0].headers.get("authorization")).toBe("Bearer token");
      expect(k.calls[0].headers.get("accept")).toBe("text/html");
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(res.headers.get("content-security-policy")).toContain("sandbox");
      expect(await res.text()).toBe("<p>hi</p>");
    },
  );
});
