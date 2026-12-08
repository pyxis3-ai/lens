import { cluster, HOME, k8sGet, k8sRead, k8sWrite } from "./kube";
import { KINDS, objectPath } from "./kinds";
import { store } from "./db";

export function editable(object: any) {
  const { status, ...rest } = object;
  const { managedFields, uid, creationTimestamp, generation, selfLink, ...metadata } = rest.metadata;
  return { ...rest, metadata };
}

const scope = () => (cluster().name === HOME ? "" : `${cluster().name}:`);

export const resource = {
  versions: (path: string) => store.edits(scope() + path),

  async save(path: string, object: any) {
    const before = await k8sGet(path);
    if (!before) return { ok: false, error: "not found" };
    const res = await k8sWrite("PUT", path, editable(object));
    if (res.ok)
      store.saveEdit(
        scope() + path,
        JSON.stringify(editable(before), (key, value) => (key === "resourceVersion" ? undefined : value)),
      );
    return res;
  },

  async restore(id: number) {
    const edit = store.edit(id);
    const path = edit?.path.slice(scope().length);
    return edit && edit.path === scope() + path && path!.startsWith("/") ? this.save(path!, JSON.parse(edit.object)) : { ok: false, error: "no such version in this cluster" };
  },

  async rollback(namespace: unknown, name: unknown) {
    const replicaSet = await k8sRead(objectPath(KINDS.replicaset, namespace, name));
    const owner = replicaSet.metadata.ownerReferences?.find((o: any) => o.kind === "Deployment");
    if (!owner) return { ok: false, error: `${name} belongs to no deployment` };
    const path = objectPath(KINDS.deployment, namespace, owner.name);
    const deployment = await k8sRead(path);
    const { "pod-template-hash": _, ...labels } = replicaSet.spec.template.metadata.labels;
    return this.save(path, { ...deployment, spec: { ...deployment.spec, template: { ...replicaSet.spec.template, metadata: { ...replicaSet.spec.template.metadata, labels } } } });
  },
};
