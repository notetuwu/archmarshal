// The language servers running now, one process per page connection, and how one is ended.
import { spawnSync, type ChildProcess } from "node:child_process";
import type { WebSocket } from "ws";
import { WIN, type Server } from "./servers";

// ---- Running ones: a process per page connection ----
export interface Running {
  server: Server;
  proc: ChildProcess;
  ws: WebSocket;
  done: boolean;
}
export const running = new Set<Running>();

/** Ends a server: its input closes (which asks it to stop), and if it's still there a moment later it is ended with
 *  what it started (tsserver, under TypeScript's). */
export function stop(r: Running) {
  if (r.done) return;
  r.done = true;
  running.delete(r);
  try {
    r.proc.stdin?.end();
  } catch {
    /* gone */
  }
  const pid = r.proc.pid;
  setTimeout(() => {
    if (r.proc.exitCode == null && pid) kill(pid);
  }, 1500).unref();
}
export function kill(pid: number) {
  if (WIN) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else
    try {
      process.kill(pid);
    } catch {
      /* gone */
    }
}
process.on("exit", () => {
  for (const r of running) if (r.proc.pid && r.proc.exitCode == null) kill(r.proc.pid);
});
