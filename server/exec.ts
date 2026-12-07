import { k8sGetToken } from "./k8s";
import { config } from "./config";
const sessions = new Map<any, WebSocket>();
const encoder = new TextEncoder();

const CH_STDIN = 0,
  CH_STDOUT = 1,
  CH_STDERR = 2,
  CH_RESIZE = 3;

export async function startExec(clientWs: any) {
  const { namespace, pod, container, command, label } = clientWs.data;
  const token = await k8sGetToken();
  if (!token) {
    clientWs.send("\r\n[exec] No service account token available\r\n");
    clientWs.close();
    return;
  }

  const params =
    [...(container ? [["container", container]] : []), ...command.map((c: string) => ["command", c])].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&") + "&stdin=1&stdout=1&stderr=1&tty=1";
  const url = `${config.k8sWs}/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(pod)}/exec?${params}`;

  try {
    const wsUrl = `${url}&protocols=v4.channel.k8s.io`;

    const k8sWs = new WebSocket(wsUrl, { headers: { Authorization: `Bearer ${token}`, "Sec-WebSocket-Protocol": "v4.channel.k8s.io" }, tls: { rejectUnauthorized: false } } as any);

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
