import { k8sGet, k8sRead, parseCpu, parseMem, Refused } from "./kube";
import { helm } from "./helm";

type Row = Record<string, any>;
export type Kind = {
  group: string;
  version: string;
  plural: string;
  cluster?: boolean;
  shape?: (item: any) => Row;
  list?: () => Promise<Row[]>;
  get?: (namespace: string, name: string) => Promise<any>;
};

export const meta = (x: any) => ({ namespace: x.metadata.namespace ?? "", name: x.metadata.name, age: x.metadata.creationTimestamp, labels: x.metadata.labels ?? {} });

const image = (x: any) => x.spec.template.spec.containers?.[0]?.image || "";
const subjects = (x: any) => (x.subjects || []).map((s: any) => `${s.kind}/${s.name}`).join(", ");
const rbac = (plural: string, shape: (x: any) => Row, cluster?: boolean): Kind => ({ group: "rbac.authorization.k8s.io", version: "v1", plural, cluster, shape: (x) => ({ ...meta(x), ...shape(x) }) });
const role = (x: any) => ({ rules: (x.rules || []).length });
const binding = (x: any) => ({ role: `${x.roleRef.kind}/${x.roleRef.name}`, subjects: subjects(x) });

async function nodes() {
  const [nodeData, topData] = await Promise.all([k8sRead("/api/v1/nodes"), k8sGet("/apis/metrics.k8s.io/v1beta1/nodes")]);
  const top = new Map<string, any>((topData?.items || []).map((t: any) => [t.metadata.name, t.usage]));
  return (nodeData.items || []).map((n: any) => {
    const usage = top.get(n.metadata.name);
    const conditions = n.status.conditions || [];
    return {
      ...meta(n),
      status: conditions.find((c: any) => c.type === "Ready")?.status === "True" ? "Ready" : "NotReady",
      unschedulable: !!n.spec.unschedulable,
      roles: Object.keys(n.metadata.labels || {})
        .filter((l) => l.startsWith("node-role.kubernetes.io/"))
        .map((l) => l.split("/")[1]),
      cpu: usage ? parseCpu(usage.cpu) : null,
      memory: usage ? parseMem(usage.memory) : null,
      allocatable: { cpu: parseCpu(n.status.allocatable?.cpu || "0"), memory: parseMem(n.status.allocatable?.memory || "0"), pods: parseInt(n.status.allocatable?.pods || "0") },
      capacity: { cpu: parseCpu(n.status.capacity?.cpu || "0"), memory: parseMem(n.status.capacity?.memory || "0") },
      version: n.status.nodeInfo?.kubeletVersion,
      os: n.status.nodeInfo?.osImage,
      arch: n.status.nodeInfo?.architecture,
      containerRuntime: n.status.nodeInfo?.containerRuntimeVersion,
      conditions: conditions.filter((c: any) => ["MemoryPressure", "DiskPressure", "PIDPressure", "NetworkUnavailable"].includes(c.type) && c.status === "True").map((c: any) => c.type),
    };
  });
}

export const KINDS: Record<string, Kind> = {
  pod: { group: "", version: "v1", plural: "pods" },
  deployment: {
    group: "apps",
    version: "v1",
    plural: "deployments",
    shape: (d) => ({
      ...meta(d),
      replicas: d.spec.replicas,
      ready: d.status.readyReplicas || 0,
      upToDate: d.status.updatedReplicas || 0,
      available: d.status.availableReplicas || 0,
      image: image(d),
      conditions: (d.status.conditions || []).map((c: any) => ({ type: c.type, status: c.status })),
    }),
  },
  statefulset: { group: "apps", version: "v1", plural: "statefulsets", shape: (s) => ({ ...meta(s), replicas: s.spec.replicas, ready: s.status.readyReplicas || 0, image: image(s) }) },
  daemonset: {
    group: "apps",
    version: "v1",
    plural: "daemonsets",
    shape: (d) => ({
      ...meta(d),
      desired: d.status.desiredNumberScheduled || 0,
      ready: d.status.numberReady || 0,
      upToDate: d.status.updatedNumberScheduled || 0,
      available: d.status.numberAvailable || 0,
      image: image(d),
    }),
  },
  replicaset: {
    group: "apps",
    version: "v1",
    plural: "replicasets",
    shape: (r) => ({
      ...meta(r),
      desired: r.spec.replicas ?? 0,
      ready: r.status.readyReplicas || 0,
      available: r.status.availableReplicas || 0,
      owner: r.metadata.ownerReferences?.[0]?.name || "",
      revision: Number(r.metadata.annotations?.["deployment.kubernetes.io/revision"] ?? 0),
    }),
  },
  service: {
    group: "",
    version: "v1",
    plural: "services",
    shape: (s) => ({
      ...meta(s),
      type: s.spec.type,
      clusterIP: s.spec.clusterIP,
      externalIP: s.status?.loadBalancer?.ingress?.[0]?.ip || s.spec.externalIPs?.[0] || "",
      ports: (s.spec.ports || []).map((p: any) => `${p.port}${p.nodePort ? ":" + p.nodePort : ""}/${p.protocol}`).join(", "),
      forwardable: (s.spec.ports || []).filter((p: any) => p.protocol === "TCP").map((p: any) => p.port),
    }),
  },
  configmap: { group: "", version: "v1", plural: "configmaps", shape: (c) => ({ ...meta(c), keys: Object.keys(c.data || {}).length }) },
  secret: { group: "", version: "v1", plural: "secrets", shape: (s) => ({ ...meta(s), type: s.type, keys: Object.keys(s.data || {}).length }) },
  pvc: {
    group: "",
    version: "v1",
    plural: "persistentvolumeclaims",
    shape: (p) => ({
      ...meta(p),
      status: p.status.phase,
      volume: p.spec.volumeName || "",
      capacity: p.status.capacity?.storage || p.spec.resources?.requests?.storage || "?",
      storageClass: p.spec.storageClassName,
      accessModes: p.spec.accessModes,
    }),
  },
  ingress: {
    group: "networking.k8s.io",
    version: "v1",
    plural: "ingresses",
    shape: (i) => ({
      ...meta(i),
      class: i.spec?.ingressClassName || i.metadata.annotations?.["kubernetes.io/ingress.class"] || "",
      hosts: i.spec?.rules?.map((r: any) => r.host).filter(Boolean) || [],
      routes:
        i.spec?.rules?.flatMap((r: any) => (r.http?.paths || []).map((p: any) => ({ host: r.host, path: p.path || "/", service: p.backend?.service?.name, port: p.backend?.service?.port?.number }))) ||
        [],
      healthPath: i.metadata.annotations?.["lens.pyxis3.ai/health-path"] || "/",
      address: i.status?.loadBalancer?.ingress?.[0]?.ip || "",
      tls: !!i.spec?.tls?.length,
    }),
  },
  cronjob: {
    group: "batch",
    version: "v1",
    plural: "cronjobs",
    shape: (c) => ({ ...meta(c), schedule: c.spec.schedule, suspend: c.spec.suspend ?? false, active: c.status.active?.length || 0, lastSchedule: c.status.lastScheduleTime }),
  },
  job: {
    group: "batch",
    version: "v1",
    plural: "jobs",
    shape: (j) => ({
      ...meta(j),
      completions: `${j.status.succeeded || 0}/${j.spec.completions || 1}`,
      duration: j.status.startTime && j.status.completionTime ? Math.round((new Date(j.status.completionTime).getTime() - new Date(j.status.startTime).getTime()) / 1000) : null,
      status: j.status.conditions?.[0]?.type || (j.status.active ? "Running" : "Unknown"),
    }),
  },
  node: { group: "", version: "v1", plural: "nodes", cluster: true, list: nodes },
  certificate: {
    group: "cert-manager.io",
    version: "v1",
    plural: "certificates",
    shape: (c) => ({
      ...meta(c),
      ready: c.status?.conditions?.find((x: any) => x.type === "Ready")?.status === "True",
      notAfter: c.status?.notAfter,
      renewalTime: c.status?.renewalTime,
      dnsNames: c.spec?.dnsNames,
    }),
  },
  namespace: { group: "", version: "v1", plural: "namespaces", cluster: true, shape: (n) => ({ ...meta(n), status: n.status?.phase }) },
  serviceaccount: { group: "", version: "v1", plural: "serviceaccounts", shape: (s) => ({ ...meta(s), secrets: (s.secrets || []).length + (s.imagePullSecrets || []).length }) },
  role: rbac("roles", role),
  clusterrole: rbac("clusterroles", role, true),
  rolebinding: rbac("rolebindings", binding),
  clusterrolebinding: rbac("clusterrolebindings", binding, true),
  networkpolicy: {
    group: "networking.k8s.io",
    version: "v1",
    plural: "networkpolicies",
    shape: (n) => ({
      ...meta(n),
      pods:
        Object.entries(n.spec.podSelector?.matchLabels || {})
          .map(([k, v]) => `${k}=${v}`)
          .join(", ") || "every pod",
      types: (n.spec.policyTypes || []).join(", "),
    }),
  },
  storageclass: {
    group: "storage.k8s.io",
    version: "v1",
    plural: "storageclasses",
    cluster: true,
    shape: (s) => ({ ...meta(s), provisioner: s.provisioner, reclaim: s.reclaimPolicy, default: s.metadata.annotations?.["storageclass.kubernetes.io/is-default-class"] === "true" }),
  },
  pv: {
    group: "",
    version: "v1",
    plural: "persistentvolumes",
    cluster: true,
    shape: (p) => ({
      ...meta(p),
      status: p.status.phase,
      capacity: p.spec.capacity?.storage,
      claim: p.spec.claimRef ? `${p.spec.claimRef.namespace}/${p.spec.claimRef.name}` : "",
      storageClass: p.spec.storageClassName,
      reclaim: p.spec.persistentVolumeReclaimPolicy,
    }),
  },
  hpa: {
    group: "autoscaling",
    version: "v2",
    plural: "horizontalpodautoscalers",
    shape: (h) => ({
      ...meta(h),
      target: `${h.spec.scaleTargetRef.kind}/${h.spec.scaleTargetRef.name}`,
      min: h.spec.minReplicas ?? 1,
      max: h.spec.maxReplicas,
      current: h.status?.currentReplicas ?? 0,
    }),
  },
  crd: {
    group: "apiextensions.k8s.io",
    version: "v1",
    plural: "customresourcedefinitions",
    cluster: true,
    shape: (c) => ({ ...meta(c), group: c.spec.group, scope: c.spec.scope, versions: c.spec.versions.map((v: any) => v.name).join(", ") }),
  },
  helm: { group: "", version: "v1", plural: "secrets", list: helm.list, get: helm.get },
};

export async function resolve(id: unknown): Promise<Kind> {
  if (typeof id === "string" && Object.hasOwn(KINDS, id)) return KINDS[id];
  if (typeof id !== "string" || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(id)) throw new Refused(`Lens does not know the kind ${id}`);
  const crd = await k8sRead(`/apis/apiextensions.k8s.io/v1/customresourcedefinitions/${id}`);
  return { group: crd.spec.group, version: crd.spec.versions.find((v: any) => v.storage).name, plural: crd.spec.names.plural, cluster: crd.spec.scope === "Cluster" };
}

const base = (kind: Kind) => (kind.group ? `/apis/${kind.group}/${kind.version}` : "/api/v1");
export const listPath = (kind: Kind) => `${base(kind)}/${kind.plural}`;
export function objectPath(kind: Kind, namespace: unknown, name: unknown) {
  if (kind.get) throw new Refused("Lens only reads this kind");
  if (typeof name !== "string" || !name || (!kind.cluster && (typeof namespace !== "string" || !namespace))) throw new Refused("a name is needed, and a namespace for kinds that live in one");
  return `${base(kind)}${kind.cluster ? "" : `/namespaces/${encodeURIComponent(namespace as string)}`}/${kind.plural}/${encodeURIComponent(name)}`;
}
export const ownerKind = (object: any) => {
  const owner = object.metadata?.ownerReferences?.[0];
  return owner && Object.hasOwn(KINDS, owner.kind.toLowerCase()) ? { kind: owner.kind.toLowerCase() as string, name: owner.name as string } : null;
};
