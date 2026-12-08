import { timeAgo, daysUntil } from "./formatters";
import type { ResourceCol } from "./types";

export type KindTab = { tab: string; kind: string; what: string; cols: ResourceCol[]; fault?: (row: any) => boolean; eager?: boolean; readOnly?: boolean };

const ns: ResourceCol = { h: "NS", cls: "text-zinc-500", val: (r) => r.namespace };
const nm: ResourceCol = { h: "NAME", cls: "text-zinc-300", val: (r) => r.name };
const age: ResourceCol = { h: "AGE", r: true, cls: "text-zinc-600", val: (r) => timeAgo(r.age), sort: (r) => r.age };
const img: ResourceCol = { h: "IMAGE", cls: "text-zinc-600 max-w-48 truncate", val: (r) => r.image };
const text = (h: string, field: string, cls = "text-zinc-500"): ResourceCol => ({ h, cls, val: (r) => r[field] });
const count = (h: string, field: string): ResourceCol => ({ h, r: true, val: (r) => r[field] });
const good = (h: string, field: string, ...fine: string[]): ResourceCol => ({ h, cls: (r) => (fine.includes(r[field]) ? "text-emerald-400" : "text-amber-400"), val: (r) => r[field] });
const readyOf = (wanted: string): ResourceCol => ({
  h: "READY",
  r: true,
  cls: (r) => (!r[wanted] ? "text-zinc-600" : r.ready === r[wanted] ? "text-emerald-400" : "text-amber-400"),
  val: (r) => `${r.ready}/${r[wanted]}`,
  sort: (r) => r.ready,
});
const short = (r: any, wanted: string) => r.ready < r[wanted];

export const POD_FAULT = (p: any) => p.status !== "Succeeded" && (p.status !== "Running" || !p.ready);

export const KIND_TABS: KindTab[] = [
  {
    tab: "deploy",
    kind: "deployment",
    what: "deployments",
    eager: true,
    fault: (r) => short(r, "replicas"),
    cols: [ns, nm, readyOf("replicas"), count("UP-TO-DATE", "upToDate"), count("AVAILABLE", "available"), age, img],
  },
  { tab: "sts", kind: "statefulset", what: "statefulsets", eager: true, fault: (r) => short(r, "replicas"), cols: [ns, nm, readyOf("replicas"), age, img] },
  {
    tab: "ds",
    kind: "daemonset",
    what: "daemonsets",
    eager: true,
    fault: (r) => short(r, "desired"),
    cols: [ns, nm, readyOf("desired"), count("UP-TO-DATE", "upToDate"), count("AVAILABLE", "available"), age, img],
  },
  {
    tab: "rs",
    kind: "replicaset",
    what: "replicasets",
    eager: true,
    fault: (r) => short(r, "desired"),
    cols: [ns, nm, readyOf("desired"), count("AVAILABLE", "available"), text("OWNER", "owner", "text-zinc-600"), count("REVISION", "revision"), age],
  },
  {
    tab: "svc",
    kind: "service",
    what: "services",
    eager: true,
    cols: [
      ns,
      nm,
      text("TYPE", "type", "text-zinc-400"),
      text("CLUSTER-IP", "clusterIP"),
      { h: "EXTERNAL-IP", cls: "text-zinc-500", val: (r) => r.externalIP || "-" },
      text("PORT(S)", "ports", "text-zinc-400 max-w-48 truncate"),
      age,
    ],
  },
  { tab: "cm", kind: "configmap", what: "configmaps", eager: true, cols: [ns, nm, count("KEYS", "keys"), age] },
  { tab: "sec", kind: "secret", what: "secrets", eager: true, cols: [ns, nm, text("TYPE", "type"), count("KEYS", "keys"), age] },
  {
    tab: "pvc",
    kind: "pvc",
    what: "claims",
    eager: true,
    fault: (r) => r.status !== "Bound",
    cols: [
      ns,
      nm,
      good("STATUS", "status", "Bound"),
      text("VOLUME", "volume", "text-zinc-600 max-w-32 truncate"),
      count("CAPACITY", "capacity"),
      { h: "ACCESS", cls: "text-zinc-600", val: (r) => r.accessModes?.join(", ") },
      text("CLASS", "storageClass", "text-zinc-600"),
      age,
    ],
  },
  {
    tab: "ing",
    kind: "ingress",
    what: "ingresses",
    eager: true,
    cols: [
      ns,
      nm,
      text("CLASS", "class"),
      { h: "HOSTS", cls: "text-zinc-400 max-w-48 truncate", val: (r) => r.hosts.join(", ") },
      { h: "ADDRESS", cls: "text-zinc-500", val: (r) => r.address || "-" },
      { h: "TLS", cls: (r) => (r.tls ? "text-emerald-400" : "text-zinc-600"), val: (r) => (r.tls ? "🔒" : "-") },
      age,
    ],
  },
  {
    tab: "cj",
    kind: "cronjob",
    what: "cronjobs",
    eager: true,
    cols: [
      ns,
      nm,
      text("SCHEDULE", "schedule", "text-zinc-400"),
      { h: "SUSPEND", cls: (r) => (r.suspend ? "text-amber-400" : "text-zinc-600"), val: (r) => r.suspend },
      count("ACTIVE", "active"),
      { h: "LAST", r: true, cls: "text-zinc-600", val: (r) => (r.lastSchedule ? timeAgo(r.lastSchedule) : "-"), sort: (r) => r.lastSchedule ?? "" },
      age,
    ],
  },
  {
    tab: "job",
    kind: "job",
    what: "jobs",
    eager: true,
    fault: (r) => r.status === "Failed",
    cols: [
      ns,
      nm,
      count("COMPLETIONS", "completions"),
      { h: "STATUS", cls: (r) => (r.status === "Complete" ? "text-emerald-400" : r.status === "Failed" ? "text-red-400" : "text-amber-400"), val: (r) => r.status },
      { h: "DURATION", r: true, cls: "text-zinc-600", val: (r) => (r.duration !== null ? r.duration + "s" : "-"), sort: (r) => r.duration ?? -1 },
      age,
    ],
  },
  {
    tab: "node",
    kind: "node",
    what: "nodes",
    eager: true,
    fault: (r) => r.status !== "Ready" || r.unschedulable || r.conditions.length > 0,
    cols: [
      nm,
      good("STATUS", "status", "Ready"),
      { h: "SCHEDULING", cls: (r) => (r.unschedulable ? "text-amber-400" : "text-zinc-600"), val: (r) => (r.unschedulable ? "cordoned" : "open") },
      { h: "ROLES", cls: "text-zinc-500", val: (r) => r.roles.join(", ") },
      text("VERSION", "version"),
      text("OS", "os", "text-zinc-600"),
      age,
    ],
  },
  {
    tab: "cert",
    kind: "certificate",
    what: "certificates",
    fault: (r) => !r.ready,
    cols: [
      ns,
      nm,
      { h: "READY", cls: (r) => (r.ready ? "text-emerald-400" : "text-red-400"), val: (r) => (r.ready ? "yes" : "no") },
      {
        h: "EXPIRES",
        r: true,
        cls: (r) => (daysUntil(r.notAfter) < 14 ? "text-amber-400" : "text-zinc-600"),
        val: (r) => (r.notAfter ? `${daysUntil(r.notAfter)}d` : "-"),
        sort: (r) => r.notAfter ?? "",
      },
      { h: "DNS NAMES", cls: "text-zinc-600 max-w-96 truncate", val: (r) => r.dnsNames?.join(", ") },
      age,
    ],
  },
  { tab: "ns", kind: "namespace", what: "namespaces", fault: (r) => r.status !== "Active", cols: [nm, good("STATUS", "status", "Active"), age] },
  { tab: "sa", kind: "serviceaccount", what: "service accounts", cols: [ns, nm, count("SECRETS", "secrets"), age] },
  { tab: "role", kind: "role", what: "roles", cols: [ns, nm, count("RULES", "rules"), age] },
  { tab: "crole", kind: "clusterrole", what: "cluster roles", cols: [nm, count("RULES", "rules"), age] },
  { tab: "rb", kind: "rolebinding", what: "role bindings", cols: [ns, nm, text("ROLE", "role", "text-zinc-400"), text("SUBJECTS", "subjects", "text-zinc-500 max-w-96 truncate"), age] },
  { tab: "crb", kind: "clusterrolebinding", what: "cluster role bindings", cols: [nm, text("ROLE", "role", "text-zinc-400"), text("SUBJECTS", "subjects", "text-zinc-500 max-w-96 truncate"), age] },
  { tab: "netpol", kind: "networkpolicy", what: "network policies", cols: [ns, nm, text("PODS", "pods", "text-zinc-400 max-w-64 truncate"), text("TYPES", "types"), age] },
  {
    tab: "sc",
    kind: "storageclass",
    what: "storage classes",
    cols: [nm, text("PROVISIONER", "provisioner", "text-zinc-400"), text("RECLAIM", "reclaim"), { h: "DEFAULT", cls: "text-zinc-500", val: (r) => (r.default ? "yes" : "-") }, age],
  },
  {
    tab: "pv",
    kind: "pv",
    what: "volumes",
    fault: (r) => !["Bound", "Available"].includes(r.status),
    cols: [
      nm,
      good("STATUS", "status", "Bound", "Available"),
      count("CAPACITY", "capacity"),
      text("CLAIM", "claim", "text-zinc-400"),
      text("CLASS", "storageClass", "text-zinc-600"),
      text("RECLAIM", "reclaim"),
      age,
    ],
  },
  { tab: "hpa", kind: "hpa", what: "autoscalers", cols: [ns, nm, text("TARGET", "target", "text-zinc-400"), count("MIN", "min"), count("MAX", "max"), count("CURRENT", "current"), age] },
  { tab: "crd", kind: "crd", what: "custom resource definitions", cols: [nm, text("GROUP", "group", "text-zinc-400"), text("SCOPE", "scope"), text("VERSIONS", "versions"), age] },
  {
    tab: "helm",
    kind: "helm",
    what: "Helm releases",
    readOnly: true,
    fault: (r) => r.status !== "deployed",
    cols: [ns, nm, count("REVISION", "revision"), good("STATUS", "status", "deployed"), text("CHART", "chart", "text-zinc-400"), text("APP VERSION", "appVersion"), age],
  },
];

export const customTab = (kind: string): KindTab => ({ tab: kind, kind, what: kind, cols: [ns, nm, age] });
export const tabOf = (kind: string) => (kind === "pod" ? "pods" : KIND_TABS.find((t) => t.kind === kind)?.tab);
