import { cluster, k8sRead, kubeOptions } from "./kube";

const sessions = new Map<any, WebSocket>();
const encoder = new TextEncoder();
const [CH_STDIN, CH_STDOUT, CH_STDERR, CH_RESIZE] = [0, 1, 2, 3];
const PROTOCOL = "v4.channel.k8s.io";
const quietly = (run: () => void) => {
  try {
    run();
  } catch {}
};

export async function startExec(clientWs: any) {
  const { namespace, pod, container, command, label } = clientWs.data;
  const path = `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod)}`;
  try {
    const tty = command || (await k8sRead(path)).spec.containers.find((c: any) => c.name === container)?.tty;
    const params = [...(container ? [["container", container]] : []), ...(command ?? []).map((c: string) => ["command", c]), ["stdin", 1], ["stdout", 1], ["stderr", 1], ["tty", tty ? 1 : 0]];
    const url = `${cluster().ws}${path}/${command ? "exec" : "attach"}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}&protocols=${PROTOCOL}`;
    const options = await kubeOptions({ headers: { "Sec-WebSocket-Protocol": PROTOCOL } });
    const k8sWs = new WebSocket(url, { ...options, headers: Object.fromEntries(options.headers) } as any);
    k8sWs.binaryType = "arraybuffer";
    const decoders: Record<number, TextDecoder> = { [CH_STDOUT]: new TextDecoder(), [CH_STDERR]: new TextDecoder() };
    const end = (notice: string) => {
      sessions.delete(clientWs);
      quietly(() => clientWs.send(`\r\n\x1b[31m[exec]\x1b[0m ${notice}\r\n`));
      quietly(() => clientWs.close());
    };

    k8sWs.onopen = () => {
      if (clientWs.readyState !== WebSocket.OPEN) return k8sWs.close();
      sessions.set(clientWs, k8sWs);
      quietly(() => clientWs.send(`\x1b[32m[exec]\x1b[0m Connected to ${label}\r\n`));
    };
    k8sWs.onmessage = (event: MessageEvent) => {
      try {
        const data = new Uint8Array(event.data as ArrayBuffer);
        const decoder = decoders[data[0]];
        if (data.length >= 2 && decoder) clientWs.send(decoder.decode(data.subarray(1), { stream: true }));
      } catch (e) {
        console.error("[exec] message error:", e);
      }
    };
    k8sWs.onclose = () => end("Session closed");
    k8sWs.onerror = (e: Event) => {
      console.error("[exec] k8s WebSocket error:", (e as ErrorEvent).message || "unknown");
      end("Connection error");
    };
  } catch (e) {
    quietly(() => clientWs.send(`\r\n[exec] Failed to connect: ${(e as Error).message}\r\n`));
    quietly(() => clientWs.close());
  }
}

export function execMessage(clientWs: any, msg: string | Buffer) {
  const k8sWs = sessions.get(clientWs);
  if (!k8sWs || k8sWs.readyState !== WebSocket.OPEN || typeof msg !== "string") return;
  const frame = (ch: number, s: string) => k8sWs.send(new Uint8Array([ch, ...encoder.encode(s)]));
  try {
    const p = JSON.parse(msg);
    if (p.type === "resize") return frame(CH_RESIZE, JSON.stringify({ Width: p.cols, Height: p.rows }));
  } catch {}
  frame(CH_STDIN, msg);
}

export function stopExec(clientWs: any) {
  quietly(() => sessions.get(clientWs)?.close());
  sessions.delete(clientWs);
}
