import { computed, reactive, ref } from "vue";

type Dialog = { text: string; detail: string; value: string | null; settle: (answer: string | boolean | null) => void };
export const ui = reactive({
  toasts: [] as { id: number; text: string; ok: boolean }[],
  dialog: null as Dialog | null,
  failures: {} as Record<string, string>,
});

const TOAST_MS = 6000;
let toastId = 0;
export function notify(text: string, ok = false) {
  const id = ++toastId;
  ui.toasts.push({ id, text, ok });
  setTimeout(() => (ui.toasts = ui.toasts.filter((t) => t.id !== id)), TOAST_MS);
}

const dialog = <T extends string | boolean | null>(text: string, detail: string, value: string | null) =>
  new Promise<T>((resolve) => {
    ui.dialog?.settle(ui.dialog.value === null ? false : null);
    ui.dialog = { text, detail, value, settle: (answer) => ((ui.dialog = null), resolve(answer as T)) };
  });
export const approve = (text: string, detail = "") => dialog<boolean>(text, detail, null);
export const ask = (text: string) => dialog<string | null>(text, "", "");

export async function load(what: string, run: () => Promise<unknown>) {
  try {
    await run();
    delete ui.failures[what];
  } catch (e) {
    ui.failures[what] = (e as Error).message;
  }
}

export async function act(what: string, run: () => Promise<unknown>, quiet = false) {
  try {
    await run();
    if (!quiet) notify(`${what}: done`, true);
    return true;
  } catch (e) {
    notify(`${what}: ${(e as Error).message}`);
    return false;
  }
}

export const copy = (text: string) => act(`Copying ${text}`, () => navigator.clipboard.writeText(text), true).then((done) => done && notify(`Copied ${text}`, true));

export function useMarks<T>(rows: () => T[], key: (row: T) => string) {
  const marked = ref(new Set<string>());
  return {
    marked,
    chosen: computed(() => rows().filter((r) => marked.value.has(key(r)))),
    all: computed({
      get: () => rows().length > 0 && rows().every((r) => marked.value.has(key(r))),
      set: (on) => (marked.value = new Set(on ? rows().map(key) : [])),
    }),
    toggle: (row: T) => void (marked.value.delete(key(row)) || marked.value.add(key(row))),
    clear: () => (marked.value = new Set()),
  };
}
