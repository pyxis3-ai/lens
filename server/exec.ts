import { cluster, k8sRead, kubeOptions } from "./kube";
const sessions = new Map<any, WebSocket>();
const encoder = new TextEncoder();

const CH_STDIN = 0,
  CH_STDOUT = 1,
  CH_STDERR = 2,
  CH_RESIZE = 3;

export async function startExec(clientWs: any) {
  const { namespace, pod, container, command, label } = clientWs.data;
  const path = `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod)}`;

  try {
    const tty = command || (await k8sRead(path)).spec.containers.find((c: any) => c.name === container)?.tty;
    const params = [...(container ? [["container", container]] : []), ...(command ?? []).map((c: string) => ["command", c]), ["stdin", 1], ["stdout", 1], ["stderr", 1], ["tty", tty ? 1 : 0]];
    const url = `${cluster().ws}${path}/${command ? "exec" : "attach"}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
    const wsUrl = `${url}&protocols=v4.channel.k8s.io`;

    const options = await kubeOptions({ headers: { "Sec-WebSocket-Protocol": "v4.channel.k8s.io" } });
    const k8sWs = new WebSocket(wsUrl, { ...options, headers: Object.fromEntries(options.headers) } as any);

    k8sWs.binaryType = "arraybuffer";

    k8sWs.onopen = () => {
      if (clientWs.readyState !== WebSocket.OPEN) {
        k8sWs.close();
        return;
      }
      sessions.set(clientWs, k8sWs);
      try {
        clientWs.send(`\x1b[32m[exec]\x1b[0m Connected to ${label}\r\n`);
      } catch {}
    };

    k8sWs.onmessage = (event: MessageEvent) => {
      try {
        const data = new Uint8Array(event.data as ArrayBuffer);
        if (data.length < 2) return;

        const channel = data[0];
        const payload = data.slice(1);

        if (channel === CH_STDOUT || channel === CH_STDERR) {
          const text = new TextDecoder().decode(payload);
          clientWs.send(text);
        }
      } catch (e) {
        console.error("[exec] message error:", e);
      }
    };

    k8sWs.onclose = () => {
      sessions.delete(clientWs);
      try {
        clientWs.send("\r\n\x1b[31m[exec]\x1b[0m Session closed\r\n");
      } catch {}
      try {
        clientWs.close();
      } catch {}
    };

    k8sWs.onerror = (e: Event) => {
      console.error("[exec] k8s WebSocket error:", (e as ErrorEvent).message || "unknown");
      sessions.delete(clientWs);
      try {
        clientWs.send("\r\n\x1b[31m[exec]\x1b[0m Connection error\r\n");
      } catch {}
      try {
        clientWs.close();
      } catch {}
    };
  } catch (e) {
    clientWs.send(`\r\n[exec] Failed to connect: ${(e as Error).message}\r\n`);
    clientWs.close();
  }
}

export function execMessage(clientWs: any, msg: string | Buffer) {
  const k8sWs = sessions.get(clientWs);
  if (!k8sWs || k8sWs.readyState !== WebSocket.OPEN || typeof msg !== "string") return;

  const frame = (ch: number, s: string) => {
    const e = encoder.encode(s);
    const buf = new Uint8Array(1 + e.length);
    buf[0] = ch;
    buf.set(e, 1);
    k8sWs.send(buf);
  };

  try {
    const p = JSON.parse(msg);
    if (p.type === "resize") return frame(CH_RESIZE, JSON.stringify({ Width: p.cols, Height: p.rows }));
  } catch {}
  frame(CH_STDIN, msg);
}

export function stopExec(clientWs: any) {
  const k8sWs = sessions.get(clientWs);
  if (k8sWs) {
    try {
      k8sWs.close();
    } catch {}
    sessions.delete(clientWs);
  }
}
