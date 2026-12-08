import { k8sGet, k8sWrite } from "./k8s";
import { store } from "./db";

export function editable(object: any) {
  const { status, ...rest } = object;
  const { managedFields, resourceVersion, uid, creationTimestamp, generation, selfLink, ...metadata } = rest.metadata;
  return { ...rest, metadata };
}

export const resource = {
  async save(path: string, object: any) {
    const before = await k8sGet(path);
    if (!before) return { ok: false, error: "not found" };
    const res = await k8sWrite("PUT", path, editable(object));
    if (res.ok) store.saveEdit(path, JSON.stringify(editable(before)));
    return { ok: res.ok, error: res.ok ? undefined : res.data?.message || `status ${res.status}` };
  },

  async restore(id: number) {
    const edit = store.edit(id);
    return edit ? this.save(edit.path, JSON.parse(edit.object)) : { ok: false, error: "no such version" };
  },
};
