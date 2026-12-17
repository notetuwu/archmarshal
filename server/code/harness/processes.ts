// The harness's processes: ended with everything they started, all of them when the server ends; and the harness
// started outside a turn, to be asked something (side).
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";

/** The session to go on with isn't there (it was made with another model's config, or cleaned away). */
export class NoSession extends Error {}

/** Ends the harness and everything it started (on Windows a plain kill leaves the commands it runs). */
export function killTree(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" }).on(
        "error",
        () => child.kill(),
      );
    } catch {
      child.kill();
    }
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill();
    }
  }
}

/** The harnesses running now: ended with the server (a restart while it works would leave them behind, still at it). */
export const running = new Set<ChildProcessWithoutNullStreams>();
function endAll() {
  for (const c of running) {
    if (!c.pid || c.exitCode !== null) continue;
    try {
      if (process.platform === "win32")
        spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], {
          windowsHide: true,
          stdio: "ignore",
          timeout: 4000,
        });
      else process.kill(-c.pid, "SIGTERM");
    } catch {
      /* gone already */
    }
  }
  running.clear();
}
process.once("exit", endAll);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.once(sig, () => {
    endAll();
    process.exit(0);
  });

/** Starts the harness to be asked something or told one thing, outside a turn: its lines as they come, and a way to
 *  write to it. */
export function side(
  bin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal | undefined,
  onLine: (ev: any, write: (o: object) => void, end: () => void) => void,
  onClose: (stderr: string) => void,
) {
  const child = spawn(bin, args, { cwd, windowsHide: true, env, detached: process.platform !== "win32" });
  let buf = "",
    stderr = "",
    over = false;
  const write = (o: object) => {
    try {
      child.stdin.write(`${JSON.stringify(o)}\n`);
    } catch {
      /* it's gone */
    }
  };
  const end = () => {
    if (over) return;
    over = true;
    try {
      child.stdin.end();
    } catch {
      /* gone */
    }
    setTimeout(() => killTree(child), 5000).unref();
  };
  const stop = () => killTree(child);
  running.add(child);
  signal?.addEventListener("abort", stop);
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const text = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        onLine(JSON.parse(text), write, end);
      } catch {
        /* not JSON */
      }
    }
  });
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  child.stdin.on("error", () => {});
  child.on("error", (e) => {
    stderr += e.message;
  });
  child.on("close", () => {
    running.delete(child);
    signal?.removeEventListener("abort", stop);
    onClose(stderr);
  });
  return { write, end };
}
