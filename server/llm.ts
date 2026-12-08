import { k8sGet } from "./kube";
import { memo } from "./cache";
import type { LLMEndpoint } from "../src/lib/types";

const DEFAULT_PORTS = [8000, 3000, 8080, 5000, 11434, 8888, 8081, 4000];

const PROBE_TIMEOUT_MS = 1500;

const RUNTIME_PATTERNS: [RegExp, string][] = [
  [/vllm/i, "vllm"],
  [/text-generation-inference|tgi/i, "tgi"],
  [/llama[._ -]?cpp|llama-?server/i, "llama.cpp"],
  [/ollama/i, "ollama"],
  [/sglang/i, "sglang"],
  [/triton/i, "triton"],
  [/infinity/i, "infinity"],
];

const OWNED_BY: Record<string, string> = { vllm: "vllm", llamacpp: "llama.cpp", "llama.cpp": "llama.cpp", tgi: "tgi", huggingface: "tgi", ollama: "ollama", sglang: "sglang" };

const matchRuntime = (s: string) => RUNTIME_PATTERNS.find(([rx]) => rx.test(s))?.[1];
const isInferenceImage = (img?: string) => !!img && (!!matchRuntime(img) || /lorax|huggingface|openai|mistral|llm|inference|embed/i.test(img));

type PortCandidate = { namespace: string; service: string; port: number; image?: string };

async function listServiceCandidates(): Promise<PortCandidate[]> {
  const [svcs, pods] = await Promise.all([k8sGet("/api/v1/services"), k8sGet("/api/v1/pods")]);
  const podImageByLabel: Record<string, string> = {};
  for (const p of pods?.items || []) {
    const image = p.spec?.containers?.[0]?.image;
    if (p.metadata?.namespace && image) for (const [k, v] of Object.entries(p.metadata.labels || {})) podImageByLabel[`${p.metadata.namespace}/${k}=${v}`] = String(image);
  }
  return (svcs?.items || [])
    .filter((s: any) => s.metadata?.namespace && s.metadata.name)
    .flatMap((s: any): PortCandidate[] => {
      const { namespace, name: service } = s.metadata;
      const image = Object.entries(s.spec?.selector || {})
        .map(([k, v]) => podImageByLabel[`${namespace}/${k}=${v}`])
        .find(Boolean);
      const ports = (s.spec?.ports || []).filter((p: any) => (!p.protocol || p.protocol === "TCP") && typeof p.port === "number").map((p: any) => p.port);
      return (ports.length ? ports : DEFAULT_PORTS).map((port: number) => ({ namespace, service, port, image }));
    })
    .sort((a: PortCandidate, b: PortCandidate) => Number(isInferenceImage(b.image)) - Number(isInferenceImage(a.image)));
}

function detectRuntime(modelsJson: any, headers: Headers, image?: string): string {
  const ownedBy = String(modelsJson?.data?.[0]?.owned_by ?? "").toLowerCase();
  const ollamaShape = Array.isArray(modelsJson?.models) && !Array.isArray(modelsJson?.data);
  return OWNED_BY[ownedBy] || matchRuntime(headers.get("server") || "") || (image ? matchRuntime(image) : undefined) || (ollamaShape ? "ollama" : "openai-compat");
}

async function probe(c: PortCandidate): Promise<LLMEndpoint | null> {
  const url = `http://${c.service}.${c.namespace}.svc.cluster.local:${c.port}`;
  const t0 = performance.now();
  try {
    const res = await fetch(`${url}/v1/models`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), headers: { accept: "application/json" } });
    const latencyMs = Math.round(performance.now() - t0);
    if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return null;
    const body = await res.json();
    const models: string[] = Array.isArray(body?.data) ? body.data.map((m: any) => m?.id).filter((id: any) => typeof id === "string") : [];
    return models.length
      ? { namespace: c.namespace, service: c.service, port: c.port, url, status: "ok", models, latencyMs, runtime: detectRuntime(body, res.headers, c.image), servedBy: c.image }
      : null;
  } catch {
    return null;
  }
}

const BATCH = 16;
const endpoints = memo<LLMEndpoint[]>(30_000, async () => {
  const candidates = await listServiceCandidates();
  const byKey = new Map<string, LLMEndpoint>();
  for (let i = 0; i < candidates.length; i += BATCH)
    for (const r of await Promise.all(candidates.slice(i, i + BATCH).map(probe))) {
      if (!r) continue;
      const key = `${r.namespace}/${[...r.models].sort().join(",")}`;
      if (!byKey.has(key) || r.latencyMs < byKey.get(key)!.latencyMs) byKey.set(key, r);
    }
  return [...byKey.values()].sort((a, b) => a.namespace.localeCompare(b.namespace) || a.service.localeCompare(b.service));
});

export const llm = { endpoints };
