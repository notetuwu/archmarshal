// What the started browser answers on its port for being driven: its own process, and its page.
import { sleep } from "./state";

/** The browser's own process id, as it says itself (0 when it doesn't say within three seconds). */
export function browserPid(url: string): Promise<number> {
  return new Promise<number>((done) => {
    const ws = new WebSocket(url),
      quit = (n: number) => {
        clearTimeout(t);
        try {
          ws.close();
        } catch {
          /* gone */
        }
        done(n);
      };
    const t = setTimeout(() => quit(0), 3000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "SystemInfo.getProcessInfo" }));
    ws.onmessage = (m) => {
      try {
        quit(Number(JSON.parse(String(m.data)).result?.processInfo?.find((p: any) => p.type === "browser")?.id) || 0);
      } catch {
        quit(0);
      }
    };
    ws.onerror = () => quit(0);
  });
}

/** The browser's page to connect to, asked for again for a while (six seconds or so); null when there's none. */
export async function pageTarget(port: number): Promise<any> {
  let target: any = null;
  for (let i = 0; i < 40 && !target; i++) {
    const list: any = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) }).then(
      (r) => r.json(),
      () => null,
    );
    target = Array.isArray(list) ? list.find((t) => t.type === "page" && t.webSocketDebuggerUrl) : null;
    if (!target) await sleep(150);
  }
  return target;
}
