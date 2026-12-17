// Running a project's tests: the person's command in a folder, as them, one run at a time per project.
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import type { Project } from "../../../shared/projects";
import { TEST_MINUTES, type TestRun } from "../../../shared/tests";
import { isDir, keep, KEEP, RUNS, runsOf } from "./kept";
import { sendBack } from "./send-back";

/** The run going on now in each project: its process, its timer, and how it's being ended. */
export const live = new Map<
  string,
  { run: TestRun; child: ChildProcess; timer: NodeJS.Timeout; end?: "stopped" | "replaced" | "timeout" }
>();

export function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === "win32")
      spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" }).on(
        "error",
        () => child.kill(),
      );
    else process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill();
    } catch {
      /* gone */
    }
  }
}

/** Ends the run going on in a project (false: none was). */
export function stopTests(project: string, how: "stopped" | "replaced" = "stopped"): boolean {
  const l = live.get(project);
  if (!l) return false;
  l.end = how;
  killTree(l.child);
  return true;
}

/** Starts the project's tests in a folder (the one going on is stopped: its place is taken). */
export function startTests(
  p: Project,
  o: { by: TestRun["by"]; folder: string; chatId?: string; answerAt?: number },
): TestRun {
  const t = p.tests!,
    list = runsOf(p.id);
  stopTests(p.id, "replaced");
  const run: TestRun = {
    id: crypto.randomBytes(6).toString("hex"),
    project: p.id,
    command: t.command,
    folder: o.folder,
    by: o.by,
    ...(o.chatId ? { chatId: o.chatId, answerAt: o.answerAt } : {}),
    state: "running",
    startedAt: Date.now(),
    output: "",
  };
  list.push(run);
  if (list.length > RUNS) list.splice(0, list.length - RUNS);
  keep(p.id);
  if (!isDir(o.folder)) {
    Object.assign(run, { state: "error", ms: 0, note: `The folder ${o.folder} isn't there (any more).` });
    keep(p.id);
    return run;
  }
  // As the person, in the folder, with their environment (without what only tells this server where it runs).
  const env: NodeJS.ProcessEnv = { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" };
  for (const k of ["PORT", "APP_PORT", "PORTAL_DATA", "PORTAL_DIST"]) delete env[k];
  let child: ChildProcess;
  // (Its errors into the same pipe as the rest, so what it printed reads in the order it was printed. cmd.exe can't
  // group a command whose quotes hold brackets: that one is run as it is, its errors in a pipe of their own.)
  const line =
    process.platform !== "win32"
      ? `{ ${t.command}\n} 2>&1`
      : t.command.includes('"')
        ? t.command
        : `(${t.command}) 2>&1`;
  try {
    child = spawn(line, {
      cwd: o.folder,
      shell: true,
      windowsHide: true,
      detached: process.platform !== "win32",
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    Object.assign(run, { state: "error", ms: 0, note: (e as Error).message });
    keep(p.id);
    return run;
  }
  const add = (c: Buffer) => {
    run.output += c.toString("utf8");
    if (run.output!.length > KEEP * 1.25) {
      run.output = run.output!.slice(-KEEP);
      run.cut = true;
    }
    keep(p.id);
  };
  child.stdout?.on("data", add);
  child.stderr?.on("data", add);
  const timer = setTimeout(
    () => {
      const l = live.get(p.id);
      if (l?.run === run) {
        l.end = "timeout";
        killTree(child);
      }
    },
    (t.minutes || TEST_MINUTES) * 60_000,
  );
  const me = { run, child, timer } as {
    run: TestRun;
    child: ChildProcess;
    timer: NodeJS.Timeout;
    end?: "stopped" | "replaced" | "timeout";
  };
  live.set(p.id, me);
  let over = false;
  const done = (code: number | null, error?: string) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    if (live.get(p.id) === me) live.delete(p.id);
    run.ms = Date.now() - run.startedAt;
    run.code = code;
    run.state = me.end || (error ? "error" : code === 0 ? "passed" : "failed");
    if (error) run.note = error;
    if (me.end === "timeout") run.output += `\n\n(Stopped after ${t.minutes || TEST_MINUTES} min: they took too long.)`;
    keep(p.id);
    if (run.by === "turn" && (run.state === "failed" || run.state === "timeout")) void sendBack(run).catch(() => {});
  };
  child.on("error", (e: NodeJS.ErrnoException) =>
    done(null, e.code === "ENOENT" ? "The command couldn't be started (is its program installed?)." : e.message),
  );
  child.on("close", (code) => done(code));
  return run;
}
