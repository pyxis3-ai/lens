import { config } from "./config";

export type LogHit = { time: string; namespace: string; pod: string; container: string; run: number; line: string };

export function parseLogHits(output: string): LogHit[] {
  return [...output.matchAll(/^.*\/([^/_]+)_([^/_]+)_[^/]+\/([^/]+)\/(\d+)\.log[^:]*:(\S+) std(?:out|err) [FP] (.*)$/gm)]
    .map(([, namespace, pod, container, run, time, line]) => ({ time, namespace, pod, container, run: Number(run), line }))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}

export async function searchLogs(query: string, namespace: string): Promise<LogHit[]> {
  const proc = Bun.spawn(
    ["sh", "-c", 'find "$1" -path "$2" -name "*.log*" -print0 | xargs -0 -r zgrep -H -F -i -m "$3" -e "$4"', "sh", config.podLogDir, `*/${namespace || "*"}_*`, String(config.logSearchPerFile), query],
    { stdout: "pipe", stderr: "ignore" },
  );
  const timer = setTimeout(() => proc.kill(), config.logSearchTimeout);
  const output = await new Response(proc.stdout).text();
  clearTimeout(timer);
  return parseLogHits(output).slice(0, config.logSearchLimit);
}
