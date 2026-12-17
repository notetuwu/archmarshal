// A project's tests as a step (shared/tests.ts): the person's own command, run as them, by hand in the project's
// folder or, when a code turn of the project ends that changed files, in that chat's folder. One run at a time per
// project: a new one stops the one still going. Its output's end is kept (data/tests/<project>.json, the last runs),
// the chat says under the answer whether they passed, and a failure can go back to the chat: by the person's hand, or
// by itself a few times per message the person sent, so the model can fix what it broke without going round forever.
//
// The command is read from the project's own file, which only the project's page sets (server/projects.ts): nothing a
// model's tool or an app sends reaches it.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Project } from "../../shared/projects";
import type { Part } from "../../shared/types";
import {
  AUTO_SENT,
  failureText,
  SEND_BACK_MOST,
  TEST_MINUTES,
  type ProjectTests,
  type TestRun,
  type TestsState,
} from "../../shared/tests";
import { DATA, readChat } from "../store";
import { readProject } from "../projects";
import { runDone, runStates, startRun } from "../runs";

type Reply = (status: number, body: unknown) => void;

const DIR = path.join(DATA, "tests");
/** What's kept of a run's output: its end. */
const KEEP = 200_000;
/** Runs kept per project. */
const RUNS = 40;

const fileOf = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(DIR, `${id}.json`) : null);
const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** A project's tests as the person set them, checked (the PATCH): null to switch them off, or what's wrong. */
export function testsOf(b: unknown): ProjectTests | null | string {
  if (b === null) return null;
  const t = b as Partial<ProjectTests> | undefined;
  if (!t || typeof t !== "object" || typeof t.command !== "string")
    return "Say the test command (or null to switch the tests off).";
  const command = t.command.trim();
  if (!command) return null;
  if (command.length > 1000 || command.includes("\0") || /[\r\n]/.test(command))
    return "The test command is one line of at most 1,000 characters.";
  const sendBack = Math.round(Number(t.sendBack) || 0),
    minutes = Math.round(Number(t.minutes) || TEST_MINUTES);
  if (sendBack < 0 || sendBack > SEND_BACK_MOST)
    return `Failures go back by themselves at most ${SEND_BACK_MOST} times.`;
  if (minutes < 1 || minutes > 120) return "The time limit is between 1 and 120 minutes.";
  return {
    command,
    ...(t.afterTurn === true ? { afterTurn: true } : {}),
    ...(sendBack ? { sendBack } : {}),
    ...(minutes !== TEST_MINUTES ? { minutes } : {}),
  };
}

// ---- The runs, kept --------------------------------------------------------------------------------------------------

const kept = new Map<string, TestRun[]>();
function runsOf(project: string): TestRun[] {
  let list = kept.get(project);
  if (list) return list;
  const f = fileOf(project);
  try {
    list = f ? JSON.parse(fs.readFileSync(f, "utf8")) : [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list)) list = [];
  // (One that was running when the server stopped didn't finish.)
  for (const r of list)
    if (r.state === "running") {
      r.state = "stopped";
      r.note = "Archmarshal's server stopped while they ran.";
    }
  kept.set(project, list);
  return list;
}
const writing = new Set<string>();
function keep(project: string) {
  if (writing.has(project)) return;
  writing.add(project);
  // (Written a moment later, once: output comes in many small pieces.)
  setTimeout(() => {
    writing.delete(project);
    const f = fileOf(project),
      list = kept.get(project);
    if (!f || !list) return;
    try {
      fs.mkdirSync(DIR, { recursive: true });
      const tmp = `${f}.${crypto.randomBytes(4).toString("hex")}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(list.slice(-RUNS)));
      fs.renameSync(tmp, f);
    } catch {
      /* kept in memory all the same */
    }
  }, 400);
}
const bare = (r: TestRun): TestRun => {
  const { output: _o, ...rest } = r;
  return rest;
};

// ---- Running ---------------------------------------------------------------------------------------------------------

/** The run going on now in each project: its process, its timer, and how it's being ended. */
const live = new Map<
  string,
  { run: TestRun; child: ChildProcess; timer: NodeJS.Timeout; end?: "stopped" | "replaced" | "timeout" }
>();

function killTree(child: ChildProcess) {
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
function startTests(p: Project, o: { by: TestRun["by"]; folder: string; chatId?: string; answerAt?: number }): TestRun {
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

/** A failure after a turn goes back to the chat by itself, when the project says so and the times for the person's
 *  last message aren't used up. It waits until the chat's turn is wholly through, and not when anything else came
 *  since (a newer run, a new turn). */
async function sendBack(run: TestRun) {
  const p = readProject(run.project),
    most = Math.min(SEND_BACK_MOST, p?.tests?.sendBack || 0),
    chatId = run.chatId;
  if (!most || !chatId) return;
  await runDone(chatId);
  const list = runsOf(run.project);
  if (list.findLast((r) => r.chatId === chatId) !== run) return;
  if (runStates().some((s) => s.chatId === chatId && (s.state === "working" || s.state === "waiting"))) return;
  const chat = readChat(chatId);
  // (Not in a chat that keeps going by itself: Keep going has its own rounds.)
  if (!chat?.code || chat.loop) return;
  // How many went back by themselves since the person last wrote.
  let n = 0;
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    if (m.role !== "user") continue;
    if ((m.text || "").startsWith(AUTO_SENT)) n++;
    else break;
  }
  if (n >= most) {
    run.limit = most;
    keep(run.project);
    return;
  }
  const model = chat.messages.findLast((m) => m.role === "assistant" && m.model)?.model;
  if (!model) return;
  run.auto = { n: n + 1, of: most };
  keep(run.project);
  try {
    await startRun({
      chatId,
      text: failureText(run, run.auto),
      images: [],
      model,
      tools: true,
      code: { folder: chat.code.folder, allow: chat.code.allow },
    });
  } catch (e) {
    delete run.auto;
    run.note = `It couldn't be sent back: ${(e as Error).message}`;
    keep(run.project);
  }
}

/** A code turn of a project's chat ended (harness.ts calls this as it ends): when it changed files and the project
 *  runs its tests after a turn, they run now, in the chat's folder. */
export function afterTurn(r: {
  chat: { id: string; project?: string; messages: { role: string; at: number }[] };
  folder: string;
  parts: Part[];
  signal: AbortSignal;
}) {
  if (r.signal.aborted || !r.chat.project) return;
  const p = readProject(r.chat.project);
  if (!p?.tests?.command || !p.tests.afterTurn) return;
  const changed = r.parts.some(
    (x) => x.type === "code" && (x.kind === "edit" || x.kind === "write") && x.status === "done",
  );
  if (!changed) return;
  const answer = r.chat.messages.findLast((m) => m.role === "assistant");
  try {
    startTests(p, { by: "turn", folder: r.folder, chatId: r.chat.id, answerAt: answer?.at });
  } catch {
    /* the turn's end isn't held up by its tests */
  }
}

// ---- For Archmarshal's own tools (server/own/git.ts) -----------------------------------------------------------------
// They read the runs, start one by hand (after the person said yes to the command, shown to them) and stop one. The
// command is still only the project's own, read from its file here: nothing they're called with reaches it.

/** The project's runs kept (the latest last, with their output's end), and the one going on now. */
export const testRuns = (project: string): { runs: TestRun[]; running: TestRun | null } => ({
  runs: runsOf(project).slice(),
  running: live.get(project)?.run || null,
});
/** A run by hand of the project's own command, in its folder (or the folder of one of its chats, `folder`). */
export function runTestsByHand(project: string, folder?: string): TestRun {
  const p = readProject(project);
  if (!p?.tests?.command) throw new Error("This project has no test command.");
  return startTests(p, { by: "hand", folder: folder || p.folder });
}

// ---- The routes (/api/projects/:id/tests…, from server/projects.ts) ---------------------------------------------------

export function handleTests(
  method: string,
  p: Project,
  rest: string[],
  query: URLSearchParams | null,
  reply: Reply,
): boolean {
  const list = runsOf(p.id);
  if (!rest.length && method === "GET") {
    const chat = query?.get("chat") || "",
      running = live.get(p.id)?.run;
    const state: TestsState = {
      running: running ? bare(running) : null,
      last: list.length ? bare(list[list.length - 1]) : null,
      runs: chat ? list.filter((r) => r.chatId === chat).map(bare) : [],
    };
    reply(200, state);
  } else if (!rest.length && method === "POST") {
    if (!p.tests?.command) {
      reply(400, { error: "This project has no test command. Set one first (the project's menu → Tests)." });
      return true;
    }
    reply(200, bare(startTests(p, { by: "hand", folder: p.folder })));
  } else if (rest.length === 1 && rest[0] === "stop" && method === "POST") reply(200, { ok: stopTests(p.id) });
  else if (rest.length === 1 && method === "GET") {
    const run = list.find((r) => r.id === rest[0]);
    if (run) reply(200, run);
    else reply(404, { error: "That run isn't kept any more." });
  } else return false;
  return true;
}
