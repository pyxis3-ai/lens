import { k8sRead } from "./kube";

export const decodeRelease = (release: string) => JSON.parse(new TextDecoder().decode(Bun.gunzipSync(Buffer.from(Buffer.from(release, "base64").toString(), "base64"))));

async function latest(path: string): Promise<any[]> {
  const newest = new Map<string, any>();
  for (const secret of (await k8sRead(`${path}?labelSelector=${encodeURIComponent("owner=helm")}`)).items || []) {
    const id = `${secret.metadata.namespace}/${secret.metadata.labels.name}`;
    if (Number(secret.metadata.labels.version) > Number(newest.get(id)?.metadata.labels.version ?? 0)) newest.set(id, secret);
  }
  return [...newest.values()];
}

export const helm = {
  async list() {
    return (await latest("/api/v1/secrets")).map((secret) => {
      const { chart } = decodeRelease(secret.data.release);
      return {
        namespace: secret.metadata.namespace,
        name: secret.metadata.labels.name,
        age: secret.metadata.creationTimestamp,
        labels: {},
        revision: Number(secret.metadata.labels.version),
        status: secret.metadata.labels.status,
        chart: `${chart.metadata.name}-${chart.metadata.version}`,
        appVersion: chart.metadata.appVersion ?? "",
      };
    });
  },

  async get(namespace: string, name: string) {
    const secret = (await latest(`/api/v1/namespaces/${encodeURIComponent(namespace)}/secrets`)).find((s) => s.metadata.labels.name === name);
    if (!secret) throw new Error(`no Helm release is called ${namespace}/${name}`);
    const release = decodeRelease(secret.data.release);
    return { kind: "HelmRelease", metadata: { namespace, name }, revision: release.version, info: release.info, chart: release.chart.metadata, values: release.config, manifest: release.manifest };
  },
};
