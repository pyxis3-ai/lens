type Ref = { kind: string; name: string };
type Branch = Ref & { namespace: string; ok: boolean; note?: string; children: Branch[] };
export type Finding = Ref & { namespace: string; level: "error" | "warning" | "info"; message: string };

function podRefs(spec: any): Ref[] {
  const refs = new Map<string, Ref>();
  const add = (kind: string, name?: string) => name && refs.set(`${kind}/${name}`, { kind, name });
  const source = (v: any) => {
    add("secret", v.secret?.secretName ?? v.secret?.name);
    add("configmap", v.configMap?.name);
    add("pvc", v.persistentVolumeClaim?.claimName);
  };
  for (const v of spec.volumes ?? []) {
    source(v);
    (v.projected?.sources ?? []).forEach(source);
  }
  for (const c of [...(spec.containers ?? []), ...(spec.initContainers ?? [])]) {
    for (const e of c.env ?? []) {
      add("secret", e.valueFrom?.secretKeyRef?.name);
      add("configmap", e.valueFrom?.configMapKeyRef?.name);
    }
    for (const e of c.envFrom ?? []) {
      add("secret", e.secretRef?.name);
      add("configmap", e.configMapRef?.name);
    }
  }
  for (const s of spec.imagePullSecrets ?? []) add("secret", s.name);
  add("serviceaccount", spec.serviceAccountName);
  return [...refs.values()];
}

export const USED_BY_PODS = ["secret", "configmap", "pvc", "serviceaccount"];
export const usedBy = (pods: any[], kind: string, name: string): string[] => pods.filter((p) => podRefs(p.spec).some((r) => r.kind === kind && r.name === name)).map((p) => p.metadata.name);

const id = (x: any) => `${x.metadata.namespace}/${x.metadata.name}`;
const finished = (pod: any) => pod.status.phase === "Succeeded";
export const built = (pod: any, container: string): string | undefined => pod.status.containerStatuses?.find((s: any) => s.name === container)?.imageID?.match(/@(sha256:[0-9a-f]{64})/)?.[1];
const unready = (pod: any) => (pod.status.containerStatuses ?? []).filter((s: any) => !s.ready).map((s: any) => s.name);

export function xray(pods: any[], replicasets: any[]): Branch[] {
  const deploymentOf = new Map(replicasets.map((r) => [id(r), r.metadata.ownerReferences?.[0]]));
  const roots = new Map<string, Branch>();
  for (const pod of pods) {
    const namespace = pod.metadata.namespace;
    const ready = new Map<string, boolean>((pod.status.containerStatuses ?? []).map((s: any) => [s.name, s.ready]));
    const branch: Branch = {
      kind: "pod",
      namespace,
      name: pod.metadata.name,
      ok: finished(pod) || (pod.status.phase === "Running" && !unready(pod).length),
      note: pod.status.phase,
      children: [
        ...pod.spec.containers.map((c: any) => ({ kind: "container", namespace, name: c.name, ok: finished(pod) || !!ready.get(c.name), note: c.image, children: [] })),
        ...podRefs(pod.spec).map((r) => ({ ...r, namespace, ok: true, children: [] })),
      ],
    };
    const direct = pod.metadata.ownerReferences?.[0];
    const owner = direct?.kind === "ReplicaSet" ? (deploymentOf.get(`${namespace}/${direct.name}`) ?? direct) : direct;
    if (!owner) {
      roots.set(`pod/${id(pod)}`, branch);
      continue;
    }
    const key = `${owner.kind}/${namespace}/${owner.name}`;
    const root: Branch = roots.get(key) ?? { kind: owner.kind.toLowerCase(), namespace, name: owner.name, ok: true, children: [] };
    root.children.push(branch);
    root.ok &&= branch.ok;
    roots.set(key, root);
  }
  return [...roots.values()].sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
}

type Lists = Record<"pods" | "deployments" | "statefulsets" | "daemonsets" | "services" | "ingresses" | "configmaps" | "secrets" | "pvcs" | "jobs" | "cronjobs", any[]>;
const LEVELS = ["error", "warning", "info"];
const UNMOUNTED_SECRETS = ["helm.sh/release.v1", "kubernetes.io/service-account-token"];

export function scan(d: Lists, newest: Map<string, string | null | undefined>, also: Finding[]): Finding[] {
  const out = [...also];
  const add = (level: Finding["level"], kind: string, x: any, message: string) => out.push({ level, kind, namespace: x.metadata.namespace ?? "", name: x.metadata.name, message });
  const used = new Set<string>();

  for (const pod of d.pods) {
    const namespace = pod.metadata.namespace;
    for (const r of podRefs(pod.spec)) used.add(`${r.kind}/${namespace}/${r.name}`);
    if (finished(pod)) continue;
    if (pod.status.phase !== "Running") add("error", "pod", pod, `is ${pod.status.phase}`);
    else if (unready(pod).length) add("error", "pod", pod, `is running but not ready: ${unready(pod).join(", ")}`);
    if (!pod.metadata.ownerReferences?.length) add("warning", "pod", pod, "is run by no controller, so nothing brings it back when it is deleted");
    if (pod.spec.hostNetwork || pod.spec.hostPID) add("warning", "pod", pod, "shares the server's own network or process list");
    for (const c of pod.spec.containers) {
      const tag = c.image.split("/").pop().split(":")[1];
      if (c.securityContext?.privileged) add("warning", "pod", pod, `container ${c.name} runs privileged`);
      if (!c.resources?.limits?.memory) add("warning", "pod", pod, `container ${c.name} has no memory limit`);
      if (!c.image.includes("@") && (!tag || tag === "latest")) add("warning", "pod", pod, `container ${c.name} runs ${c.image}, a tag that moves`);
      if (!c.resources?.requests?.cpu && !c.resources?.requests?.memory) add("info", "pod", pod, `container ${c.name} requests no CPU or memory`);
      if (newest.get(c.image) && built(pod, c.name) && built(pod, c.name) !== newest.get(c.image))
        add("warning", "pod", pod, `container ${c.name} runs an older build of ${c.image} than its registry now has`);
      if (!c.readinessProbe) add("info", "pod", pod, `container ${c.name} has no readiness probe`);
      if (!c.livenessProbe) add("info", "pod", pod, `container ${c.name} has no liveness probe`);
    }
  }

  for (const [kind, list] of [
    ["deployment", d.deployments],
    ["statefulset", d.statefulsets],
  ] as const)
    for (const w of list) {
      const wanted = w.spec.replicas ?? 1;
      const ready = w.status.readyReplicas ?? 0;
      if (!wanted) add("info", kind, w, "is scaled to zero");
      else if (ready < wanted) add("error", kind, w, `has ${ready} of ${wanted} replicas ready`);
    }
  for (const ds of d.daemonsets) {
    const wanted = ds.status.desiredNumberScheduled ?? 0;
    if ((ds.status.numberReady ?? 0) < wanted) add("error", "daemonset", ds, `has ${ds.status.numberReady ?? 0} of ${wanted} pods ready`);
  }

  for (const svc of d.services) {
    const selector = Object.entries(svc.spec.selector ?? {});
    if (selector.length && !d.pods.some((p) => p.metadata.namespace === svc.metadata.namespace && selector.every(([k, v]) => p.metadata.labels?.[k] === v)))
      add("warning", "service", svc, "selects no pod");
  }

  const services = new Set(d.services.map(id));
  const secrets = new Set(d.secrets.map(id));
  for (const ing of d.ingresses) {
    const namespace = ing.metadata.namespace;
    for (const tls of ing.spec.tls ?? []) {
      if (!tls.secretName) continue;
      used.add(`secret/${namespace}/${tls.secretName}`);
      if (!secrets.has(`${namespace}/${tls.secretName}`)) add("error", "ingress", ing, `names the TLS secret ${tls.secretName}, which does not exist`);
    }
    for (const rule of ing.spec.rules ?? [])
      for (const p of rule.http?.paths ?? []) {
        const service = p.backend?.service?.name;
        if (service && !services.has(`${namespace}/${service}`)) add("error", "ingress", ing, `routes ${rule.host ?? ""}${p.path ?? "/"} to the service ${service}, which does not exist`);
      }
  }

  const unused = (kind: string, x: any) => !used.has(`${kind}/${id(x)}`);
  for (const pvc of d.pvcs) {
    if (pvc.status.phase !== "Bound") add("error", "pvc", pvc, `is ${pvc.status.phase}`);
    else if (unused("pvc", pvc)) add("info", "pvc", pvc, "is mounted by no pod");
  }
  for (const cm of d.configmaps) if (cm.metadata.name !== "kube-root-ca.crt" && unused("configmap", cm)) add("info", "configmap", cm, "is used by no pod");
  for (const s of d.secrets) if (!UNMOUNTED_SECRETS.includes(s.type) && unused("secret", s)) add("info", "secret", s, "is used by no pod or ingress");

  for (const job of d.jobs) if (job.status.conditions?.some((c: any) => c.type === "Failed" && c.status === "True")) add("warning", "job", job, "failed");
  for (const cj of d.cronjobs) if (cj.spec.suspend) add("info", "cronjob", cj, "is suspended");

  return out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
}
