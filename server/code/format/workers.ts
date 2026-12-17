// The Prettiers running: one program for each Prettier and version, asked one file at a time over its input and
// output, ended when it has had nothing to do for a while.
import { spawn, type ChildProcess } from "node:child_process";
import { node } from "../editor/find";
import { IDLE_MS, LIMIT_MS } from "./common";
import { runnerFile } from "./runner";
import { versionOf } from "./which";

export interface Answer {
  text?: string;
  skip?: string;
  error?: string;
  line?: number;
  col?: number;
  version?: string;
}
export interface Worker {
  key: string;
  proc: ChildProcess;
  waiting: Map<number, { done: (a: Answer) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>;
  idle?: NodeJS.Timeout;
  err: string;
}
export const workers = new Map<string, Worker>();
let nextId = 1;

export function end(w: Worker, why: string) {
  if (workers.get(w.key) === w) workers.delete(w.key);
  clearTimeout(w.idle);
  for (const x of w.waiting.values()) {
    clearTimeout(x.timer);
    x.fail(new Error(why));
  }
  w.waiting.clear();
  try {
    w.proc.kill();
  } catch {
    /* gone */
  }
}
process.on("exit", () => {
  for (const w of workers.values())
    try {
      w.proc.kill();
    } catch {
      /* gone */
    }
});

export function worker(pkg: string, cwd: string): Worker {
  // (One for each Prettier and version: one updated in its node_modules gets a new one.)
  const key = `${pkg}@${versionOf(pkg)}`,
    was = workers.get(key);
  if (was && was.proc.exitCode == null) return was;
  const n = node();
  const proc = spawn(n.cmd, [runnerFile(), pkg], {
    cwd,
    windowsHide: true,
    env: { ...process.env, ...n.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const w: Worker = { key, proc, waiting: new Map(), err: "" };
  workers.set(key, w);
  proc.stdin!.on("error", () => {
    /* it's gone: "exit" says so */
  });
  let buf = "";
  proc.stdout!.setEncoding("utf8");
  proc.stdout!.on("data", (d: string) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      let a: Answer & { id?: number };
      try {
        a = JSON.parse(line);
      } catch {
        continue;
      }
      const x = a.id != null ? w.waiting.get(a.id) : undefined;
      if (!x) continue;
      w.waiting.delete(a.id!);
      clearTimeout(x.timer);
      x.done(a);
    }
    if (!w.waiting.size) {
      clearTimeout(w.idle);
      w.idle = setTimeout(() => end(w, "It was ended."), IDLE_MS);
      w.idle.unref();
    }
  });
  proc.stderr!.on("data", (d) => {
    w.err = (w.err + d).slice(-2000);
  });
  proc.on("error", (e) => end(w, `Prettier couldn't be started: ${e.message}`));
  proc.on("exit", (code) =>
    end(
      w,
      `Prettier stopped${code ? ` (code ${code})` : ""}.${w.err.trim() ? ` It said: ${w.err.trim().split("\n").slice(-3).join(" ").slice(0, 400)}` : ""}`,
    ),
  );
  return w;
}
export function ask(
  pkg: string,
  cwd: string,
  q: { file: string; text: string; ignore?: string; range?: [number, number] },
): Promise<Answer> {
  const w = worker(pkg, cwd);
  clearTimeout(w.idle);
  const id = nextId++;
  return new Promise<Answer>((done, fail) => {
    const timer = setTimeout(() => {
      w.waiting.delete(id);
      end(w, "Prettier took too long, and was stopped.");
      fail(new Error(`Prettier took longer than ${LIMIT_MS / 1000} seconds, and was stopped.`));
    }, LIMIT_MS);
    w.waiting.set(id, { done, fail, timer });
    w.proc.stdin!.write(JSON.stringify({ id, ...q }) + "\n");
  });
}
