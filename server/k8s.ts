import { cluster, k8sGet, k8sRead, k8sWrite, kube, parseCpu, parseMem, Refused } from "./kube";
import { KINDS, listPath, meta, objectPath, resolve } from "./kinds";
import { scan, usedBy, xray } from "./insight";
import { store } from "./db";

const containerId = (pod: any, status: any) => `${cluster().name}/${pod.metadata.uid}/${status.name}`;
const raw = async (kind: string) => (await k8sRead(listPath(KINDS[kind]))).items || [];
const pod = (namespace: string, name: string) => objectPath(KINDS.pod, namespace, name);
const WORKLOADS = ["deployment", "statefulset", "daemonset"];
const workload = (kind: unknown, allowed: string[], namespace: unknown, name: unknown) => {
  if (!allowed.includes(kind as string)) throw new Refused(`that works on a ${allowed.join(" or a ")}, not on a ${kind}`);
  return objectPath(KINDS[kind as string], namespace, name);
};

export const k8s = {
  async pods() {
    const [podData, topData] = await Promise.all([k8sGet("/api/v1/pods"), k8sGet("/apis/metrics.k8s.io/v1beta1/pods")]);
    if (!podData?.items) return [];

    const metricsAvailable = !!topData?.items;
    const baselines = store.restartBaselines();
    const restarts = (pod: any, status: any) => Math.max(0, (status?.restartCount || 0) - (baselines.get(containerId(pod, status)) ?? 0));

    const containerMetrics: Record<string, { cpu: number; memory: number }> = {};
    const podMetrics: Record<string, { cpu: number; memory: number }> = {};
    for (const t of topData?.items || []) {
      const podKey = `${t.metadata.namespace}/${t.metadata.name}`;
      let podCpu = 0,
        podMem = 0;
      for (const c of t.containers || []) {
        const cpu = parseCpu(c.usage?.cpu);
        const mem = parseMem(c.usage?.memory);
        containerMetrics[`${podKey}/${c.name}`] = { cpu, memory: mem };
        podCpu += cpu;
        podMem += mem;
      }
      podMetrics[podKey] = { cpu: podCpu, memory: podMem };
    }

    return podData.items.map((p: any) => {
      const podKey = `${p.metadata.namespace}/${p.metadata.name}`;
      const top = podMetrics[podKey];
      const term = p.status.containerStatuses?.find((c: any) => c.lastState?.terminated)?.lastState?.terminated;

      const containers = (p.spec.containers || []).map((c: any) => {
        const cStatus = p.status.containerStatuses?.find((s: any) => s.name === c.name);
        const cMetrics = containerMetrics[`${podKey}/${c.name}`];
        return {
          name: c.name,
          ready: cStatus?.ready ?? false,
          restarts: cStatus ? restarts(p, cStatus) : 0,
          state: cStatus?.state ? Object.keys(cStatus.state)[0] : "unknown",
          cpu: cMetrics ? cMetrics.cpu : null,
          memory: cMetrics ? cMetrics.memory : null,
          requests: {
            cpu: c.resources?.requests?.cpu || null,
            memory: c.resources?.requests?.memory ? parseMem(c.resources.requests.memory) : null,
          },
          limits: {
            cpu: c.resources?.limits?.cpu || null,
            memory: c.resources?.limits?.memory ? parseMem(c.resources.limits.memory) : null,
          },
          image: c.image,
        };
      });

      const statuses = p.status.containerStatuses || [];
      const readyCount = statuses.filter((c: any) => c.ready).length;
      const totalCount = (p.spec.containers || []).length;

      return {
        ...meta(p),
        ports: [...new Set((p.spec.containers || []).flatMap((c: any) => (c.ports || []).filter((x: any) => (x.protocol ?? "TCP") === "TCP").map((x: any) => x.containerPort)))],
        status: p.status.phase,
        ready: readyCount === totalCount && totalCount > 0,
        readyCount,
        totalCount,
        restarts: statuses.reduce((s: number, c: any) => s + restarts(p, c), 0),
        containers,
        node: p.spec.nodeName,
        ip: p.status.podIP || "",
        qos: p.status.qosClass || "",
        cpu: top ? `${top.cpu.toFixed(1)}m` : metricsAvailable ? "0m" : null,
        memory: top?.memory || (metricsAvailable ? 0 : null),
        metricsAvailable,
        lastTermination: term ? { reason: term.reason, exitCode: term.exitCode, time: term.finishedAt } : null,
        ownerKind: p.metadata.ownerReferences?.[0]?.kind || "",
        ownerName: p.metadata.ownerReferences?.[0]?.name || "",
      };
    });
  },

  async list(id: unknown) {
    const kind = await resolve(id);
    return kind.list ? kind.list() : ((await k8sRead(listPath(kind))).items || []).map(kind.shape ?? meta);
  },

  async resetRestarts() {
    store.resetRestarts(
      cluster().name,
      (await raw("pod")).flatMap((p: any) => (p.status.containerStatuses || []).filter((c: any) => c.restartCount).map((c: any) => [containerId(p, c), c.restartCount])),
    );
    return { ok: true };
  },

  async podLogs(namespace: string, name: string, { container = "", tail = 200, previous = false, timestamps = false } = {}) {
    const base = `${pod(namespace, name)}/log?tailLines=${tail}${previous ? "&previous=true" : ""}${timestamps ? "&timestamps=true" : ""}`;
    const fetchLog = async (cname: string) => {
      const res = await kube(`${base}&container=${encodeURIComponent(cname)}`);
      return res.ok ? (await res.text()).split("\n").filter(Boolean) : [`Error: ${(await res.json().catch(() => null))?.message ?? res.status}`];
    };
    if (container) return fetchLog(container);

    const containers: string[] = (await k8sRead(pod(namespace, name))).spec.containers.map((c: any) => c.name);
    const logs: string[] = [];
    for (const cname of containers) {
      if (containers.length > 1) logs.push(`─── ${cname} ───`);
      logs.push(...(await fetchLog(cname)));
    }
    return logs;
  },

  async podsByLabel(namespace: string, label: string): Promise<string[]> {
    return ((await k8sRead(`/api/v1/namespaces/${encodeURIComponent(namespace)}/pods?labelSelector=${encodeURIComponent(label)}`)).items || []).map((p: any) => p.metadata.name);
  },

  patchNodeStatus(name: string, status: any) {
    return k8sWrite("PATCH", `${objectPath(KINDS.node, "", name)}/status`, { status });
  },

  async events(limit = 50) {
    return ((await k8sRead(`/api/v1/events?limit=${limit}`)).items || [])
      .sort((a: any, b: any) => new Date(b.lastTimestamp || b.metadata.creationTimestamp || 0).getTime() - new Date(a.lastTimestamp || a.metadata.creationTimestamp || 0).getTime())
      .slice(0, limit)
      .map((e: any) => ({
        namespace: e.metadata.namespace,
        type: e.type,
        reason: e.reason,
        message: e.message,
        object: `${e.involvedObject?.kind}/${e.involvedObject?.name}`,
        time: e.lastTimestamp || e.metadata.creationTimestamp,
        count: e.count || 1,
      }));
  },

  async remove(kind: unknown, namespace: unknown, name: unknown, now: boolean) {
    return k8sWrite("DELETE", objectPath(await resolve(kind), namespace, name), now ? { gracePeriodSeconds: 0 } : undefined);
  },

  restart(kind: unknown, namespace: unknown, name: unknown) {
    return k8sWrite("PATCH", workload(kind, WORKLOADS, namespace, name), { spec: { template: { metadata: { annotations: { "kubectl.kubernetes.io/restartedAt": new Date().toISOString() } } } } });
  },

  scale(kind: unknown, namespace: unknown, name: unknown, replicas: number) {
    return k8sWrite("PATCH", `${workload(kind, ["deployment", "statefulset"], namespace, name)}/scale`, { spec: { replicas } });
  },

  async trigger(namespace: unknown, name: unknown) {
    const cronJob = await k8sRead(objectPath(KINDS.cronjob, namespace, name));
    const job = `${cronJob.metadata.name.slice(0, 44)}-manual-${Math.floor(Date.now() / 1000)}`;
    const res = await k8sWrite("POST", `/apis/batch/v1/namespaces/${encodeURIComponent(cronJob.metadata.namespace)}/jobs`, {
      apiVersion: "batch/v1",
      kind: "Job",
      metadata: {
        name: job,
        annotations: { "cronjob.kubernetes.io/instantiate": "manual" },
        ownerReferences: [{ apiVersion: "batch/v1", kind: "CronJob", name: cronJob.metadata.name, uid: cronJob.metadata.uid, controller: true }],
      },
      spec: cronJob.spec.jobTemplate.spec,
    });
    return { ...res, job };
  },

  cordon(name: unknown, on: boolean) {
    return k8sWrite("PATCH", objectPath(KINDS.node, "", name), { spec: { unschedulable: on } });
  },

  async drain(name: unknown) {
    const cordoned = await this.cordon(name, true);
    if (!cordoned.ok) return cordoned;
    const movable = (await k8sRead(`/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${name}`)}`)).items.filter(
      (p: any) => p.metadata.ownerReferences?.[0]?.kind !== "DaemonSet" && !p.metadata.annotations?.["kubernetes.io/config.mirror"] && !["Succeeded", "Failed"].includes(p.status.phase),
    );
    const refused: string[] = [];
    for (const p of movable) {
      const { namespace, name: podName } = p.metadata;
      const res = await k8sWrite("POST", `${pod(namespace, podName)}/eviction`, { apiVersion: "policy/v1", kind: "Eviction", metadata: { namespace, name: podName } });
      if (!res.ok) refused.push(`${namespace}/${podName}: ${res.error}`);
    }
    return { ok: !refused.length, evicted: movable.length - refused.length, error: refused.join("; ") || undefined };
  },

  async forward(req: Request, type: string, namespace: string, name: string, port: string, rest: string) {
    const headers = new Headers(req.headers);
    for (const h of ["host", "cookie", "authorization", "x-api-secret", "x-lens-cluster", "connection", "content-length", "accept-encoding"]) headers.delete(h);
    const res = await kube(`/api/v1/namespaces/${namespace}/${type}s/${name}:${port}/proxy${rest}`, { method: req.method, headers, body: req.body, redirect: "manual" });
    const answer = new Headers(res.headers);
    for (const h of ["set-cookie", "content-encoding", "content-length"]) answer.delete(h);
    answer.set("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-popups");
    return new Response(res.body, { status: res.status, headers: answer });
  },

  async usedBy(kind: string, namespace: string, name: string) {
    return usedBy((await k8sRead(`/api/v1/namespaces/${encodeURIComponent(namespace)}/pods`)).items || [], kind, name);
  },

  async xray() {
    const [pods, replicasets] = await Promise.all([raw("pod"), raw("replicaset")]);
    return xray(pods, replicasets);
  },

  async scan() {
    const [pods, deployments, statefulsets, daemonsets, services, ingresses, configmaps, secrets, pvcs, jobs, cronjobs] = await Promise.all(
      ["pod", "deployment", "statefulset", "daemonset", "service", "ingress", "configmap", "secret", "pvc", "job", "cronjob"].map(raw),
    );
    return scan({ pods, deployments, statefulsets, daemonsets, services, ingresses, configmaps, secrets, pvcs, jobs, cronjobs });
  },
};
