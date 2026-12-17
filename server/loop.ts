// Keep going: the loop of a project's chat (shared/loop.ts; TODO.md says why it is shaped this way). From one ask the
// chat works unattended in a copy of its own, round after round:
//
//   plan     one call to the model: the ask as a checklist of what "done" means (the person can edit it at any time)
//   build    a turn of the chat, as any (server/runs.ts): told the goal, the list as it stands, what the checks and
//            the judge found, the person's notes, and how to work
//   check    no opinions: the round is committed in the copy, the project's own tests and build are run, the pages
//            the builder had open are loaded once more (console errors, a picture)
//   judge    some rounds, and whenever the builder says it's done: a fresh call that is given only the goal, the list,
//            the checks, the diff and the pictures, never the builder's conversation; its verdict sets the list
//
// until the judge says everything is met ("done"), a limit is reached or it stalls ("stopped"), or it can't go on
// ("failed"). The loop's state is in the chat (Chat.loop), a little more that only this file needs beside it in
// data/loops/<chat>/state.json, the pictures in data/loops/<chat>/shots/. A loop that was under way when the server
// stopped is taken up again when it starts, at the step it was at.
//
// The routes are listed in shared/loop.ts.
import { spawn } from "node:child_process";
import fs from "node:fs";
import type http from "node:http";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  LOOP_DEFAULTS,
  type LoopCheck,
  type LoopItem,
  type LoopRound,
  type LoopStart,
  type LoopState,
  type LoopStatus,
} from "../shared/loop";
import type { ModelMessage, Picture } from "../shared/types";
import { askModel, findModel, KNOWN_LOCAL } from "./ai";
import { closeBrowser, pageCheck, pagesOf as pagesOpened } from "./code/browser";
import { canCode } from "./code/harness";
import { hidden, scopeOf } from "./code/scope";
import { git, newProjectChat, readProject, who } from "./projects";
import { proxyPorts } from "./proxy";
import { queueRun, runDone, runStates, startRun, stopRun } from "./runs";
import { ports } from "./share";
import { folderFacts } from "./sharpen";
import { allChats, DATA, readChat, readSettings, writeChat } from "./store";
import { strataReady } from "./strata";

const LOOPS = path.join(DATA, "loops");
/** While it's one of these, a driver is (or should be) at work on it. */
const ACTIVE: LoopStatus[] = ["planning", "building", "checking", "judging", "waiting", "holding"];
/** The ones that count as work, for the minutes. */
const WORKING: LoopStatus[] = ["planning", "building", "checking", "judging"];
/** (For trying it out: every wait is divided by this.) */
const PACE = Math.max(1, Number(process.env.LOOP_PACE) || 1);
/** Strata crawls below this many tokens a second, or with more than this many megabytes a second over the bus. */
const SLOW_TOK = 12,
  BUS_MB = 4000;

/** Stopped from outside (the person's stop or pause, the server going down): the state says which; nothing to add. */
class Stopped extends Error {
  constructor() {
    super("Stopped");
  }
}
/** It can't go on. */
class Failed extends Error {}

/** What only this file needs of a loop, beside the chat's own LoopState. */
interface Mine {
  /** The builder's model. */
  model: string;
  /** The pictures sent with the ask: given to the builder with its first round. */
  images?: Picture[];
  /** The person's notes that the builder hasn't been given yet. */
  says: string[];
  /** Where the open round is: a loop that's taken up again goes on from here. */
  phase?: "build" | "check" | "judge";
  /** The copy's commit when the open round began. */
  head?: string;
  /** The builder called loop_done this round, with this summary. */
  saidDone?: string;
  /** The items the builder says are met. */
  claims: Record<string, boolean>;
  /** After each verdict: which items were still open (their ids, joined). Three the same in a row: it stalls. */
  opens: string[];
  /** The round that is told to change its approach, and why; `stuck`: that didn't help either. */
  nudge?: { round: number; why: string };
  stuck?: string;
  /** The person changed the list since the judge last looked; `looked`: the builder used its browser since. */
  edited?: boolean;
  looked?: boolean;
  /** When this loop last restarted Strata. */
  strataRestart?: number;
  /** The person said how many rounds at the most (else a small task gets few). */
  roundsGiven?: boolean;
  /** How the project's page was before the first round, when it could be looked at then (`based`: that was tried):
   *  what its console said, and what was measurably wrong with its looks (each finding with its number, by the finding
   *  without its numbers). Only what's new or worse since is the work's. */
  based?: boolean;
  before?: { errors: string[]; looks: Record<string, number> };
  /** How many verdicts in a row left items open only for want of proof; `finished`: it looks done (see `arguing`). */
  proof?: number;
  finished?: boolean;
}

/** A loop that this server knows: the chat's state as it is now (what's on disk is a copy of it), and its driver. */
interface Entry {
  chatId: string;
  loop: LoopState;
  mine: Mine;
  driving: boolean;
  ctrl?: AbortController;
  /** Its driver, until it has ended. */
  over?: Promise<void>;
  /** The ports of this computer that something listened on before the open round's turn (null: not known). */
  portsBefore?: Set<string> | null;
  /** Since when the minutes count (0: they don't). */
  workSince: number;
  /** Its open round was cut off by the server stopping. */
  cut?: boolean;
  /** Strata crawls: why. It waits before the next call to the model. */
  crawl?: string;
  /** The minutes ran out during a turn, which was stopped for it. */
  timeUp?: boolean;
  /** What the last checks wrote, in full length, for the judge. */
  outputs?: Record<string, string>;
  beat?: ReturnType<typeof setInterval>;
}
const entries = new Map<string, Entry>();
const pages = new Set<http.ServerResponse>();

const dirOf = (chatId: string) => path.join(LOOPS, chatId.replace(/[^\w-]/g, ""));
const cutTo = (s: string, n: number) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
const tail = (s: string, n: number) => (s.length > n ? `…${s.slice(-n)}` : s);
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    if (signal?.aborted) return fail(new Stopped());
    const stop = () => {
      clearTimeout(t);
      fail(new Stopped());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      done();
    }, ms / PACE);
    signal?.addEventListener("abort", stop, { once: true });
  });

// ---- The state ---------------------------------------------------------------------------------------------------------

function readMine(chatId: string): Mine {
  let m: any = null;
  try {
    m = JSON.parse(fs.readFileSync(path.join(dirOf(chatId), "state.json"), "utf8"));
  } catch {
    /* none yet */
  }
  return { model: "", says: [], claims: {}, opens: [], ...(m && typeof m === "object" ? m : {}) };
}

/** The loop of a chat, or null when it has none. */
function entryOf(chatId: string): Entry | null {
  const had = entries.get(chatId);
  if (had) return had;
  const chat = readChat(String(chatId));
  if (!chat?.loop) return null;
  const e: Entry = { chatId: chat.id, loop: chat.loop, mine: readMine(chat.id), driving: false, workSince: 0 };
  entries.set(chat.id, e);
  return e;
}

/** The minutes of work up to now are added. */
function tally(e: Entry) {
  const now = Date.now();
  if (e.workSince) {
    e.loop.workedMinutes = Math.round((e.loop.workedMinutes + (now - e.workSince) / 60_000) * 1000) / 1000;
    e.workSince = now;
  }
}

/** Writes the loop into its chat (the chat's turn keeps what's on disk: server/chat.ts) and tells who watches. */
function save(e: Entry) {
  tally(e);
  const chat = readChat(e.chatId);
  if (!chat) return;
  chat.loop = e.loop;
  if (e.loop.quiet) chat.quiet = true;
  else delete chat.quiet;
  writeChat(chat);
  try {
    fs.mkdirSync(dirOf(e.chatId), { recursive: true });
    fs.writeFileSync(path.join(dirOf(e.chatId), "state.json"), JSON.stringify(e.mine));
  } catch {
    /* the disk is full: the chat has the state that matters */
  }
  const line = `data: ${JSON.stringify({ chatId: e.chatId, loop: e.loop })}\n\n`;
  for (const res of pages) {
    try {
      res.write(line);
    } catch {
      pages.delete(res);
    }
  }
}

function set(e: Entry, status: LoopStatus, why?: string) {
  const L = e.loop;
  if (L.status === status && (L.why || "") === (why || "")) return;
  tally(e);
  L.status = status;
  if (why) L.why = why;
  else delete L.why;
  e.workSince = e.driving && WORKING.includes(status) ? Date.now() : 0;
  if (ACTIVE.includes(status) || status === "paused") delete L.endedAt;
  else {
    L.endedAt = Date.now();
    delete L.pausing;
    delete L.doing;
  }
  save(e);
}

/** What it is doing right now, in a sentence, for the page. */
function doing(e: Entry, text: string) {
  if (e.loop.doing === text) return;
  e.loop.doing = text;
  save(e);
}
/** The first item that's still open, shortly: what a round is mostly about. */
const openItem = (e: Entry) => {
  const i = e.loop.items.find((x) => x.state === "open");
  return i ? cutTo(i.text.replace(/[.!]$/, ""), 80) : "";
};

/** Why a round didn't go as usual: added to what it says already. */
function note(r: LoopRound, text: string) {
  if (!r.note?.includes(text)) r.note = cutTo(r.note ? `${r.note}; ${text}` : text, 500);
}

// One driver for a loop, whichever server process: the one that has it says so in a file, again every half minute.
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
function lock(e: Entry): boolean {
  const file = path.join(dirOf(e.chatId), "driver.lock");
  try {
    const l = JSON.parse(fs.readFileSync(file, "utf8"));
    if (l.pid !== process.pid && Date.now() - l.at < 90_000 && alive(l.pid)) return false;
  } catch {
    /* nobody has it */
  }
  const write = () => {
    try {
      fs.mkdirSync(dirOf(e.chatId), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }));
    } catch {
      /* next time */
    }
  };
  write();
  e.beat = setInterval(write, 30_000);
  e.beat.unref();
  return true;
}
function unlock(e: Entry) {
  clearInterval(e.beat);
  fs.rm(path.join(dirOf(e.chatId), "driver.lock"), () => {});
}

// ---- What the builder's tools call (server/code/mcp.ts, server/code/browser.ts) ------------------------------------------

/** The builder noted an assumption or a question (loop_note). */
export function loopNote(chatId: string, kind: "assumption" | "question", text: string): void {
  const e = entryOf(chatId),
    said = cutTo(String(text || ""), 600);
  if (!e || !said) return;
  const list = kind === "question" ? e.loop.questions : e.loop.assumptions;
  if (list.includes(said)) return;
  list.push(said);
  list.splice(0, Math.max(0, list.length - 60));
  save(e);
}

/** The builder's own view of an item (loop_item): kept as evidence with by:"builder"; never makes it "done". Returns the item's text, or null if there's no such item. */
export function loopItem(chatId: string, id: string, done: boolean, evidence: string): string | null {
  const e = entryOf(chatId),
    item = e?.loop.items.find((i) => i.id === String(id || "").trim());
  if (!e || !item) return null;
  // (What the person ticked or dropped, and what a check or the judge found met, stands as it is.)
  if (item.state === "open") {
    item.evidence =
      cutTo(String(evidence || ""), 400) ||
      (done ? "The builder says it's met." : "The builder says it isn't met yet.");
    item.by = "builder";
  }
  if (done) e.mine.claims[item.id] = true;
  else delete e.mine.claims[item.id];
  save(e);
  return item.text;
}

/** The builder says it's through (loop_done): the judge looks after this turn. */
export function loopSaysDone(chatId: string, summary: string): void {
  const e = entryOf(chatId);
  if (!e) return;
  e.mine.saidDone = cutTo(String(summary || ""), 600) || "It says everything is met.";
  save(e);
}

/** A screenshot was taken in this chat's browser (browser_screenshot): kept for the round; returns the name it's served under. */
export function loopShot(chatId: string, png: Buffer, of: string): string {
  const e = entryOf(chatId),
    r = e?.loop.rounds.at(-1),
    open = r && !r.endedAt ? r : null;
  const dir = path.join(dirOf(chatId), "shots");
  fs.mkdirSync(dir, { recursive: true });
  // (A chat without a loop may look at pages too: its pictures are kept the same way, by when they were taken.)
  let name = `s${Date.now()}.png`;
  if (open) {
    const had = (open.shots ||= []);
    for (let k = had.length + 1; ; k++) {
      name = `r${open.n}-${k}.png`;
      if (!had.some((s) => s.name === name)) break;
    }
  }
  fs.writeFileSync(path.join(dir, name), png);
  if (e && open) {
    open.shots!.push({ name, of: cutTo(String(of || "the page"), 160) });
    // (A round keeps its last 24: a builder that takes a picture after every click doesn't fill the disk.)
    for (const old of open.shots!.splice(0, Math.max(0, open.shots!.length - 24)))
      fs.rm(path.join(dir, old.name), () => {});
    save(e);
  }
  return name;
}

/** One line per item, as the builder reads the list. */
function listText(e: Entry): string {
  const lines = e.loop.items
    .filter((i) => i.state !== "dropped")
    .map((i) => {
      if (i.state === "done") return `[x] ${i.id}: ${i.text}`;
      const claimed = e.mine.claims[i.id];
      const more =
        i.by === "builder" || !i.evidence
          ? claimed
            ? " (you say it's met: not confirmed yet)"
            : ""
          : ` (${i.by === "check" ? "check" : i.by === "person" ? "the person" : "judge"}: ${cutTo(i.evidence, 220)})`;
      return `[ ] ${i.id}: ${i.text}${more}`;
    });
  const dropped = e.loop.items.filter((i) => i.state === "dropped").map((i) => i.id);
  return [
    ...lines,
    ...(dropped.length ? [`(No longer wanted, taken off by the person: ${dropped.join(", ")}.)`] : []),
  ].join("\n");
}

/** The checklist as the builder is shown it (for the tools' descriptions/results), or "" when the chat has no loop. */
export function loopListText(chatId: string): string {
  const e = entryOf(chatId);
  return e ? listText(e) : "";
}

// ---- The model, asked directly (the plan, the judge) ---------------------------------------------------------------------

/** The first JSON object (or list) in what a model wrote, whatever it put around it. */
function jsonIn(text: string): any {
  const t = text.replace(/```(?:json)?/gi, "");
  for (const [open, close] of [
    ["{", "}"],
    ["[", "]"],
  ]) {
    const from = t.indexOf(open),
      to = t.lastIndexOf(close);
    if (from >= 0 && to > from) {
      try {
        return JSON.parse(t.slice(from, to + 1));
      } catch {
        /* the other shape, or nothing */
      }
    }
  }
  return null;
}

/** Strata's own figures (what it's at, how fast, the bus); null: it doesn't answer. */
async function metrics(): Promise<any> {
  return fetch(`${readSettings().ai.strataUrl}/metrics`, { signal: AbortSignal.timeout(1500) }).then(
    (r) => (r.ok ? r.json() : null),
    () => null,
  );
}
const isStrata = (model: string) => model.startsWith("strata::");

/** A tiny request to Strata: how many tokens a second it writes right now (0: it didn't answer). */
async function probe(name: string, signal: AbortSignal): Promise<number> {
  const at = Date.now();
  try {
    const res = await fetch(`${readSettings().ai.strataUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
      body: JSON.stringify({
        model: name,
        stream: false,
        max_tokens: 64,
        messages: [{ role: "user", content: "Count from 1 to 40, the numbers only." }],
      }),
    });
    const d: any = await res.json(),
      n = Number(d?.usage?.completion_tokens) || 0;
    const said = Number((await metrics())?.requests?.[0]?.decode_tok_s) || 0;
    return said || (n ? n / Math.max(0.5, (Date.now() - at) / 1000) : 0);
  } catch {
    return 0;
  }
}

/** Before a call to a Strata model: it's there (started when it isn't), and it isn't crawling; while it is, the loop
 *  holds: it waits 5, 10, 20, then 40 minutes at a time, and tries a tiny request after each. */
async function strataGate(e: Entry, model: string) {
  if (!isStrata(model)) return;
  const signal = e.ctrl!.signal,
    name = model.slice("strata::".length);
  if (!(await metrics())) {
    set(e, "holding", "The local model isn't running: it is being started.");
    await strataReady(name, signal);
    if (!(await metrics())) throw new Error("Strata isn't answering");
  }
  for (let i = 0; e.crawl; i++) {
    const mins = Math.min(40, 5 * 2 ** i);
    set(e, "holding", `${e.crawl} It waits ${mins} minutes, then tries again.`);
    await pause(mins * 60_000, signal);
    const tok = await probe(name, signal);
    if (tok >= SLOW_TOK) delete e.crawl;
    else
      e.crawl =
        tok > 0
          ? `The local model still crawls (${Math.round(tok)} tokens a second): the graphics card is busy with something else.`
          : "The local model doesn't answer.";
  }
}

/** Does something that needs the model, again when it fails: three tries with a short pause; then the loop holds (5, 10
 *  and 20 minutes) and tries after each; then it gives up. `failed` is told each failure. */
async function attempts<T>(
  e: Entry,
  what: string,
  work: (n: number) => Promise<T>,
  failed: (n: number, why: string) => void = () => {},
): Promise<T> {
  const signal = e.ctrl!.signal;
  for (let n = 1; ; n++) {
    try {
      return await work(n);
    } catch (err) {
      if (signal.aborted || err instanceof Stopped) throw new Stopped();
      if (err instanceof Failed) throw err;
      const why = cutTo(String((err as Error)?.message || err), 240).replace(/[.\s]+$/, "");
      failed(n, why);
      if (n >= 6) throw new Failed(`${what} couldn't be reached for more than half an hour: ${why}`);
      if (n < 3) {
        await pause(20_000 * n, signal);
        continue;
      }
      const mins = [5, 10, 20][n - 3];
      set(e, "holding", `${what} doesn't answer (${why}). It tries again in ${mins} minutes.`);
      await pause(mins * 60_000, signal);
    }
  }
}

/** One answer of a model, to a question of the loop's own (nothing of the chat is in it). */
async function ask(e: Entry, model: string, messages: ModelMessage[], minutes: number): Promise<string> {
  const found = findModel(model);
  if (!found)
    throw new Failed(`The model ${model || "(none)"} isn't there (any more). Pick another one for this loop.`);
  const answer = await askModel({
    ...found,
    messages,
    tools: [],
    signal: AbortSignal.any([e.ctrl!.signal, AbortSignal.timeout(minutes * 60_000)]),
    onText: () => {},
    onThinking: () => {},
  });
  if (!answer.text.trim()) throw new Error("it returned nothing");
  return answer.text;
}

// ---- Plan ----------------------------------------------------------------------------------------------------------------

const PLAN = `You write down what "done" means for a piece of software work, as a short checklist that a builder works against and a reviewer checks, unattended. Answer with JSON only: {"items": ["…", "…"]}.

Size it to the task: 3 to 5 items for a small, precise change (a button, a fix, one function, one setting); up to 12 only for building an app or for a broad goal. Few weighty items are better than many small ones.

Each item is a RESULT the person sees or gets, concrete enough that the code, the browser or a screenshot can show whether it holds. Say what is seen or what happens ("A Retry button shows under a message that got no answer, and pressing it sends that message again"), not "works well". First the main things the goal asks for; then, only where it matters for this goal, what must not break (bad input, an empty state, a reload) and, for something with a page, how it looks and is used.

Never an item: a step of the work or its process (installing, running a command, committing); what the automatic checks decide anyway (the tests, the type check and the build passing, no errors in the console: these are run after every round and count by themselves); a constraint of the ask said again ("the changes stay in src/", "no new dependencies"); anything the goal doesn't ask for or imply. Each item is one sentence, in the language of the goal.`;

/** An item that is a check or a step of the work, not a result (a model writes them all the same): left off the list. */
const PROCESS =
  /^[`"“']?(npm|npx|pnpm|yarn|tsc|node|git|cargo|go|pytest|running|run)\b|\b(type ?check|typecheck|tsc|the build|build script|test suite|(unit |existing |all |the )tests?|lint(er|ing)?|npm (run |install|test|ci)\w*)\b[^.]{0,60}\b(pass(es|ing)?|succeeds?|completes?|exits?|clean(ly)?|without errors?|no errors?|green)\b/i;

/** What the checklist is when the model can't be got to write one: the goal's own sentences. */
function planFromGoal(goal: string): string[] {
  const parts = goal
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.replace(/^[-*\d.)\s]+/, "").trim())
    .filter((s) => s.length > 12);
  const list = (parts.length > 1 ? parts : [goal.trim()]).slice(0, 8).map((s) => cutTo(s, 300));
  return [...list, "It runs without errors, and the project's own tests and build (if it has any) pass."];
}

/** What the project is called (the copy's own folder is named after the chat). */
const projectName = (e: Entry) => {
  const id = readChat(e.chatId)?.project,
    p = id ? readProject(id) : null;
  return p ? path.basename(p.folder) || p.name : "";
};

async function plan(e: Entry) {
  const L = e.loop,
    chat = readChat(e.chatId),
    folder = chat?.place?.path || "";
  const messages: ModelMessage[] = [
    { role: "system", content: PLAN },
    {
      role: "user",
      content: `${folder ? `Where it is built:\n${folderFacts(folder, projectName(e))}\n\n` : ""}The goal:\n\n${L.goal}`,
      ...(e.mine.images?.length ? { images: e.mine.images } : {}),
    },
  ];
  let texts: string[] = await attempts(e, "The model", async () => {
    await strataGate(e, e.mine.model);
    set(e, "planning");
    doing(e, "Writing the checklist of what “done” means");
    // (An answer that can't be read is asked for once more; after that the goal's own sentences are the list.)
    for (let n = 0; n < 2; n++) {
      const said = jsonIn(await ask(e, e.mine.model, messages, 10)),
        raw = Array.isArray(said) ? said : said?.items;
      const list = (Array.isArray(raw) ? raw : [])
        .map((x: any) => cutTo(String(typeof x === "string" ? x : x?.text || ""), 300))
        .filter((s: string) => s.length > 3);
      const results = list.filter((t: string) => !PROCESS.test(t));
      if (list.length >= 2) return (results.length >= 2 ? results : list).slice(0, 12);
    }
    return [];
  });
  if (!texts.length) texts = planFromGoal(L.goal);
  // (What the person put on the list meanwhile stays, after the plan's.)
  const own = L.items.filter((i) => i.own),
    taken = new Set(own.map((i) => i.id));
  let k = 0;
  L.items = [
    ...texts.map((text): LoopItem => {
      do k++;
      while (taken.has(`i${k}`));
      return { id: `i${k}`, text, state: "open" };
    }),
    ...own,
  ];
  // (A small task doesn't need many rounds: a few, unless the person said how many.)
  if (!e.mine.roundsGiven && L.items.length <= 5) L.maxRounds = Math.min(L.maxRounds, 4);
  save(e);
}

// ---- Build ---------------------------------------------------------------------------------------------------------------

/** The round's message to the builder. Its start is the same every round (the goal, how to work); what changes comes
 *  after: the list as it stands, the last checks, the judge's findings, the person's notes. */
function roundMessage(e: Entry, r: LoopRound, again: string): string {
  const L = e.loop,
    m = e.mine,
    left = Math.max(1, Math.round(L.maxMinutes - L.workedMinutes));
  const last = L.rounds.findLast((x) => x !== r && x.checks?.length),
    verdict = L.rounds.findLast((x) => x.verdict)?.verdict,
    judged = L.rounds.findLast((x) => x.verdict)?.n;
  const bad = (last?.checks || []).filter((c) => !c.ok),
    good = (last?.checks || []).filter((c) => c.ok);
  return [
    `You are building this by yourself, in rounds, until it is complete. Nobody is there to answer questions. The goal:\n\n${L.goal.trim()}`,
    // (How to work in a loop is said once, in the harness's own instructions: here only what this round is about.)
    "Each round: pick the open items of the checklist below that matter most, build them properly, look at the result, and end with one or two sentences on what you did.",
    `Round ${r.n} of ${L.maxRounds}, about ${left} minute${left === 1 ? "" : "s"} of work left. The checklist:\n${listText(e)}`,
    ...(bad.length || good.length
      ? [
          `The checks after round ${last!.n}: ${[...bad.map((c) => `${c.name} FAILED${c.detail ? ` (${cutTo(c.detail, 400)})` : ""}`), ...(good.length ? [`passed: ${good.map((c) => c.name).join(", ")}`] : [])].join("; ")}`,
        ]
      : []),
    ...(verdict?.missing.length
      ? [
          `The judge after round ${judged}, most important first:\n${verdict.missing
            .slice(0, 6)
            .map((x, i) => `${i + 1}. ${cutTo(x, 320)}`)
            .join("\n")}`,
        ]
      : []),
    ...(m.says.length ? [`From the person, since the last round:\n${m.says.map((s) => `- ${s}`).join("\n")}`] : []),
    ...(m.nudge?.round === r.n
      ? [
          `IMPORTANT: ${m.nudge.why} What you were doing isn't getting anywhere, so change your approach this round: read the open items and the findings above again, find out why your last attempts changed nothing (run it, look at it, read the errors), and go at it another way. If an item can't be met at all, say exactly why with loop_note.`,
        ]
      : []),
    ...(again ? [`(${again})`] : []),
  ].join("\n\n");
}

/** Watches Strata while the builder's turn runs: whether it crawls (said after the turn, which is let finish), and
 *  whether it has stopped moving altogether (restarted, once an hour at most). */
function strataWatch(e: Entry, r: LoopRound): () => Promise<void> {
  let slowSince = 0,
    busHigh = 0,
    got = 0,
    movedAt = Date.now();
  return async () => {
    const m = await metrics(),
      live = m?.live;
    if (!live) return;
    const now = Date.now(),
      busy = !!live.state && live.state !== "idle",
      gen = Number(live.generated) || 0,
      tok = Number(live.tok_s) || 0,
      bus = Number(m.hardware?.gpu_pcie_rx_mb) || 0;
    const writing = busy && gen >= 16 && tok > 0;
    if (writing && tok < SLOW_TOK) slowSince ||= now;
    else if (writing) slowSince = 0;
    if (writing && bus > BUS_MB) busHigh++;
    else if (writing) busHigh = 0;
    if (slowSince && now - slowSince >= 60_000)
      e.crawl = `The local model crawls (${Math.round(tok)} tokens a second): the graphics card is busy with something else.`;
    else if (busHigh >= 6)
      e.crawl = `The local model crawls: its memory is being moved over the bus (${(bus / 1000).toFixed(1)} GB a second), the graphics card being busy with something else.`;
    else if (writing && tok >= SLOW_TOK && bus <= BUS_MB) delete e.crawl;
    const read = (Number(live.prompt_read) || 0) + gen;
    if (!busy || read > got) {
      got = busy ? read : 0;
      movedAt = now;
    } else if (now - movedAt > 5 * 60_000) {
      movedAt = now;
      if (now - (e.mine.strataRestart || 0) < 60 * 60_000) {
        e.crawl ||= "The local model hasn't moved for 5 minutes.";
        return;
      }
      // (Started again by the settings' own restart, which lays the model out anew on the memory that's free now.)
      e.mine.strataRestart = now;
      note(r, "the local model didn't move for 5 minutes and was started again");
      save(e);
      void fetch(`http://127.0.0.1:${ports.api}/api/strata/restart`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(20_000),
      }).catch(() => {});
    }
  };
}

/** The chat's place, as long as it's there to work in. */
function placeOf(e: Entry): string {
  const chat = readChat(e.chatId);
  if (!chat) throw new Failed("Its chat was deleted.");
  if (chat.place?.ended)
    throw new Failed(
      chat.place.ended === "merged"
        ? "Its work was brought into the project, so its separate copy is gone. Start a new one to go on."
        : "Its separate copy was discarded.",
    );
  const folder = chat.place?.path || "";
  if (chat.place?.kind !== "worktree" || !folder || !fs.existsSync(folder))
    throw new Failed("Its separate copy of the project isn't there any more.");
  return folder;
}

/** The builder's turn of a round: an ordinary run of the chat, waited for. */
async function build(e: Entry, r: LoopRound) {
  const L = e.loop,
    m = e.mine,
    signal = e.ctrl!.signal;
  const folder = placeOf(e);
  m.head = (await git(folder, ["rev-parse", "HEAD"])).out.trim();
  e.portsBefore = await listening();
  let again = e.cut
    ? "The server was restarted in the middle of this round, so here it is again. What you already wrote is still in the folder: look, and go on from there."
    : "";
  e.cut = false;
  await attempts(
    e,
    "The builder's model",
    async () => {
      await strataGate(e, m.model);
      // (A turn of the chat's own, a message the person sent it: let through first.)
      await runDone(e.chatId, signal);
      if (signal.aborted) throw new Stopped();
      set(e, "building");
      const wants = L.rounds.findLast((x) => x.verdict)?.verdict?.missing[0],
        open = openItem(e);
      doing(
        e,
        r.n > 1 && wants
          ? `Round ${r.n}: building. The judge wants: ${cutTo(wants, 140)}`
          : `Round ${r.n}: building${open ? ` (open: ${open})` : ""}`,
      );
      const from = Date.now(),
        says = m.says.length;
      await startRun({
        chatId: e.chatId,
        text: roundMessage(e, r, again),
        images: r.n === 1 && m.images?.length ? m.images : [],
        model: m.model,
        tools: true,
        code: { folder, allow: "loop" },
        from: { chatId: "", title: `Keep going · round ${r.n}` },
      });
      m.says.splice(0, says);
      delete m.images;
      save(e);
      const strata = isStrata(m.model) ? strataWatch(e, r) : null;
      let n = 0;
      const watch = setInterval(() => {
        const run = runStates().find((x) => x.chatId === e.chatId);
        // A step wants the person's OK: the loop waits with it, and the minutes don't count.
        // (`why` is what it waits for, the step itself: the status says that it waits.)
        if (run?.state === "waiting")
          set(e, "waiting", (run.doing || "").replace(/^Waiting for your OK:\s*/, "") || "A step wants your OK.");
        else if (run?.state === "working" && L.status === "waiting") set(e, "building");
        tally(e);
        if (L.workedMinutes >= L.maxMinutes && !e.timeUp) {
          e.timeUp = true;
          stopRun(e.chatId);
        }
        if (++n % 15 === 0) save(e);
        if (strata && n % 2 === 0) void strata();
      }, 2000);
      try {
        await runDone(e.chatId, signal);
      } finally {
        clearInterval(watch);
      }
      if (signal.aborted) throw new Stopped();
      if (L.status === "waiting") set(e, "building");
      if (e.timeUp) return;
      const run = runStates().find((x) => x.chatId === e.chatId),
        answer = readChat(e.chatId)?.messages.findLast((x) => x.role === "assistant" && x.at >= from - 1000);
      if (run?.state === "error") throw new Error(run.doing || "the turn failed");
      if (!answer?.parts?.some((p) => (p.type === "text" && p.text.trim()) || p.type === "code"))
        throw new Error("it returned nothing");
    },
    (n, why) => {
      note(r, `the builder's turn failed (${why})${n < 3 ? ", tried again" : ""}`);
      again = `Your last turn of this round ended early (${why}). What you already wrote is still in the folder: look, and go on from there.`;
      save(e);
    },
  );
}

// ---- Check ---------------------------------------------------------------------------------------------------------------

/** Runs one of the project's own commands in the copy, hidden, for so long at most; what it wrote, the end of it. */
function command(
  cmd: string,
  cwd: string,
  ms: number,
  o: { env?: Record<string, string>; said?: (out: string) => void; signal?: AbortSignal } = {},
): Promise<{ ok: boolean; out: string; late: boolean }> {
  return new Promise((done) => {
    let out = "",
      late = false,
      over = false;
    const child = spawn(cmd, {
      cwd,
      shell: true,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1", ...o.env },
    });
    const kill = () => {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform === "win32") {
        try {
          spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" }).on(
            "error",
            () => child.kill(),
          );
        } catch {
          child.kill();
        }
      } else child.kill();
    };
    const end = (ok: boolean) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", stop);
      kill();
      done({ ok, out: out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim(), late });
    };
    const stop = () => end(false);
    const timer = setTimeout(() => {
      late = true;
      end(false);
    }, ms);
    if (o.signal?.aborted) return void end(false);
    o.signal?.addEventListener("abort", stop, { once: true });
    const keep = (c: Buffer) => {
      out = (out + c.toString("utf8")).slice(-12_000);
      o.said?.(out);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("error", (err) => {
      out += String(err.message);
      end(false);
    });
    child.on("close", (code) => end(code === 0));
  });
}

const freePort = () =>
  new Promise<number>((done) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => done(p));
    });
    s.on("error", () => done(0));
  });
const answers = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(3000) }).then(
    () => true,
    () => false,
  );
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}[^\s"'`<>)\]]*/g;

/** The ports of this computer that something listens on now; null when that can't be found out. */
async function listening(): Promise<Set<string> | null> {
  const res = await command(
    process.platform === "win32" ? "netstat -ano -p tcp" : "(ss -ltn || netstat -ltn) 2>/dev/null",
    process.cwd(),
    15_000,
  );
  const found = [
    ...res.out.matchAll(/[:.](\d{2,5})\s+\S+\s+(?:LISTENING|\d+\s+LISTEN)|LISTEN\s+\d+\s+\d+\s+\S*:(\d{2,5})\s/g),
  ].map((m) => m[1] || m[2]);
  return res.ok && found.length ? new Set(found) : null;
}

/** The ports of this computer that are never the project's: the model servers' (Strata, Ollama, the others on their
 *  usual ports, the ones added by hand) and Archmarshal's own (its API, the apps it shows). */
function notTheProjects(): Set<string> {
  const ai = readSettings().ai,
    list = new Set<string>([
      String(ports.api),
      ...[...proxyPorts()].map(String),
      ...(process.env.API_PORT ? [process.env.API_PORT] : []),
    ]);
  for (const u of [
    ai.strataUrl,
    ai.ollamaUrl,
    ...ai.servers.map((x) => x.baseUrl),
    ...KNOWN_LOCAL.map(([, , base]) => base),
  ]) {
    try {
      const at = new URL(u);
      list.add(at.port || (at.protocol === "https:" ? "443" : "80"));
    } catch {
      /* not an address */
    }
  }
  return list;
}

/** The pages the builder opened in its browser lately, and those on this computer that a command it ran in this round
 *  named, as far as they still answer: a few, the ones it opened itself first. Of the pages served on this computer
 *  only what was started during the round counts (a port something listened on before is another program's, the
 *  person's other projects among them), and never a model server's page or one of Archmarshal's own. */
async function pagesOf(e: Entry, r: LoopRound): Promise<string[]> {
  const named: string[] = [],
    others = notTheProjects();
  for (const msg of readChat(e.chatId)?.messages || []) {
    if (msg.role !== "assistant" || msg.at < r.startedAt - 1000) continue;
    for (const p of msg.parts || []) {
      if (p.type !== "code" || /browser_/.test(p.tool)) continue;
      for (const u of `${p.command || ""}\n${(p.output || "").slice(0, 3000)}`.match(LOCAL_URL) || [])
        named.push(u.replace(/[.,;:!]+$/, ""));
    }
  }
  const up: string[] = [];
  for (const u of new Set([...pagesOpened(e.chatId), ...named.reverse()])) {
    if (up.length >= 3) break;
    let at: URL;
    try {
      at = new URL(u);
    } catch {
      continue;
    }
    // (A file of the copy: the browser itself refuses any other.)
    if (at.protocol === "file:") {
      up.push(u);
      continue;
    }
    if (!e.portsBefore || !at.port || e.portsBefore.has(at.port) || others.has(at.port)) continue;
    if (await answers(u)) up.push(u);
  }
  return up;
}

/** The project's own page, up for as long as `use` looks at it: served by its own start script (started here, on a
 *  port of its own where it takes one, and ended after), or its index.html opened as a file. `seen`: there was one;
 *  `script`: the script that was tried. */
async function withPage(
  folder: string,
  pkg: any,
  signal: AbortSignal,
  use: (url: string, name: string) => Promise<void>,
): Promise<{ seen: boolean; script?: string }> {
  const script = ["start", "dev", "serve", "preview"].find((s) => typeof pkg?.scripts?.[s] === "string");
  const page = ["index.html", "public/index.html", "dist/index.html"].find((f) => fs.existsSync(path.join(folder, f)));
  if (script) {
    const port = await freePort(),
      ender = new AbortController();
    let said = "",
      ended = false,
      seen = "";
    const stop = () => ender.abort();
    signal.addEventListener("abort", stop, { once: true });
    void command(`npm run ${script}`, folder, 150_000, {
      env: { PORT: String(port), BROWSER: "none" },
      signal: ender.signal,
      said: (out) => {
        said =
          out
            .match(LOCAL_URL)
            ?.at(-1)
            ?.replace(/[.,;:!]+$/, "") || said;
      },
    }).then(() => {
      ended = true;
    });
    for (let i = 0; i < 40 && !seen && !ended && !signal.aborted; i++) {
      await new Promise((d) => setTimeout(d, 750));
      for (const u of [said, `http://127.0.0.1:${port}`]) if (u && !seen && (await answers(u))) seen = u;
    }
    try {
      if (seen && !signal.aborted) await use(seen, `“npm run ${script}”`);
    } finally {
      ender.abort();
      signal.removeEventListener("abort", stop);
    }
    if (seen) return { seen: true, script };
  }
  if (page && !signal.aborted) {
    await use(pathToFileURL(path.join(folder, page)).href, page);
    return { seen: true, script };
  }
  return { seen: false, script };
}

const opens = (chatId: string, url: string) =>
  Promise.race([
    pageCheck(chatId, url),
    new Promise<never>((_, fail) => setTimeout(() => fail(new Error("It didn't load in 90 seconds")), 90_000).unref()),
  ]).catch((err: Error) => ({
    ok: false,
    title: "",
    status: 0,
    errors: [String(err?.message || err)],
    png: undefined,
    look: "",
  }));
/** What's measurably wrong with a page's looks, one finding a line; a finding without its numbers (what it is, however
 *  many), and its first number (how many, how much). */
const wrongIn = (look: string | undefined) =>
  (/Measurably wrong:\n([\s\S]*)$/.exec(look || "")?.[1] || "")
    .split("\n")
    .map((l) => l.replace(/^- /, "").trim())
    .filter(Boolean);
const kindOf = (finding: string) =>
  finding
    .replace(/\d+(\.\d+)?/g, "#")
    .replace(/“[^”]*”|"[^"]*"/g, "“…”")
    .slice(0, 200);
const amountOf = (finding: string) => Number(/\d+(\.\d+)?/.exec(finding)?.[0]) || 0;

/** Before the first round: how the project's page is as it stands (its console, what's measurably wrong with its
 *  looks), so that afterwards only what's new or worse counts as the work's. Nothing when it has no page yet. */
async function lookBefore(e: Entry) {
  const m = e.mine;
  if (m.based) return;
  m.based = true;
  let folder = "",
    pkg: any = null;
  try {
    folder = placeOf(e);
    pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
  } catch {
    /* no copy (said later), or not a node project */
  }
  if (!folder) return;
  doing(e, "Looking at the project as it is, before the first round");
  try {
    await withPage(folder, pkg, e.ctrl!.signal, async (url) => {
      const res = await opens(e.chatId, url);
      if (!res.ok) return;
      m.before = { errors: res.errors.map((x) => kindOf(String(x))), looks: {} };
      for (const w of wrongIn(res.look))
        m.before.looks[kindOf(w)] = Math.max(m.before.looks[kindOf(w)] || 0, amountOf(w));
    });
  } catch {
    /* it couldn't be looked at: no baseline */
  } finally {
    try {
      closeBrowser(e.chatId);
    } catch {
      /* closed already */
    }
  }
  if (e.ctrl!.signal.aborted) throw new Stopped();
  save(e);
}

/** Looks at the project's page after a round with the builder's browser (server/code/browser.ts): does it load, what
 *  does its console say, is anything measurably wrong with how it looks; a picture is kept. The page is the one the
 *  project's own start script serves (or its index.html); only when it has neither, the pages the builder opened. What
 *  was already so before the first round (lookBefore) isn't the work's and isn't reported. */
async function lookAtPages(
  e: Entry,
  r: LoopRound,
  folder: string,
  pkg: any,
  outputs: Record<string, string>,
): Promise<LoopCheck[]> {
  const signal = e.ctrl!.signal,
    checks: LoopCheck[] = [],
    before = e.mine.before;
  const look = async (url: string, name: string) => {
    const res = await opens(e.chatId, url);
    const errors = res.errors.map(String).filter((x) => !before?.errors.includes(kindOf(x)));
    if (res.png?.length)
      loopShot(e.chatId, res.png, `${name} after round ${r.n}${res.title ? ` (“${cutTo(res.title, 60)}”)` : ""}`);
    checks.push({
      name: `page ${name}`,
      ok: res.ok && !errors.length,
      detail: cutTo(
        !res.ok
          ? `It didn't load${res.status ? ` (${res.status})` : ""}${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : "."}`
          : errors.length
            ? `${errors.length} ${before ? "new " : ""}error${errors.length === 1 ? "" : "s"} in its console: ${errors.slice(0, 4).join(" | ")}`
            : `Loaded${res.title ? `: “${res.title}”` : ""}, nothing ${before ? "new " : ""}in its console.`,
        500,
      ),
    });
    if (!res.ok || !res.look) return;
    // What can be measured of how it looks (nothing wider than the window, no text cut off or too faint). With a look
    // from before the first round: only what's new or worse since, as a check. Without one: observations for the
    // judge, which may have been there before, and never a failure.
    const wrong = wrongIn(res.look),
      fresh = before
        ? wrong.filter((w) => {
            const was = before.looks[kindOf(w)];
            return was === undefined || amountOf(w) > was;
          })
        : [];
    const seen = res.look.split(/Measurably wrong:|Measured and fine:/)[0].trim();
    outputs[`look ${name}`] = [
      seen,
      before
        ? fresh.length
          ? `Measurably wrong, and new since the work started:\n${fresh.map((w) => `- ${w}`).join("\n")}`
          : "Nothing new is measurably wrong with how it looks."
        : wrong.length
          ? `Observations (they may have been there before the work: only count them when the goal is about the look):\n${wrong.map((w) => `- ${w}`).join("\n")}`
          : "Nothing is measurably wrong with how it looks.",
    ]
      .filter(Boolean)
      .join("\n");
    checks.push({
      name: `look ${name}`,
      ok: !fresh.length,
      detail: fresh.length
        ? cutTo(`New since the work started: ${fresh.join(" | ")}`, 500)
        : before || !wrong.length
          ? `Nothing ${before ? "new " : ""}is measurably wrong with how it looks.`
          : cutTo(`Observations, which may have been there before: ${wrong.join(" | ")}`, 500),
    });
  };
  try {
    const own = await withPage(folder, pkg, signal, look);
    if (own.seen || signal.aborted) return checks;
    const up = await pagesOf(e, r);
    for (const u of up) await look(u, u.startsWith("file:") ? decodeURIComponent(u.split("/").at(-1) || u) : u);
    if (!up.length && own.script)
      checks.push({
        name: `page “npm run ${own.script}”`,
        ok: false,
        detail: `“npm run ${own.script}” served no page within 30 seconds.`,
      });
  } finally {
    try {
      closeBrowser(e.chatId);
    } catch {
      /* it was closed already */
    }
  }
  return checks;
}

/** An item that is plainly about one of the checks is set by it: met when it passes, open again when it fails. */
function tickByChecks(e: Entry, r: LoopRound) {
  const about: [RegExp, (c: LoopCheck) => boolean][] = [
    [
      /^(all |the )?((unit|automated|existing|project'?s?( own)?) )*tests?( suite)? (all )?(pass(es)?|succeeds?|(is|are) green|runs? (through|green|clean))\b[^,;]{0,40}$/i,
      (c) => c.name === "tests",
    ],
    [
      /^(the )?(project |app )?(build|type ?check|typecheck)( script)? (pass(es)?|succeeds?|runs? (through|clean)|is clean)\b[^,;]{0,40}$/i,
      (c) => c.name === "build" || c.name === "typecheck",
    ],
  ];
  for (const item of e.loop.items) {
    if (item.state === "dropped" || item.by === "person") continue;
    const text = item.text
      .replace(/^[`"“]?npm (run )?(test|build)[`"”]?/i, (_, __, w) => (w === "test" ? "tests" : "build"))
      .replace(/[.!]$/, "")
      .trim();
    const mine = about.find(([re]) => re.test(text));
    const found = mine ? (r.checks || []).filter(mine[1]) : [];
    if (!found.length) continue;
    const ok = found.every((c) => c.ok);
    if (ok) {
      item.state = "done";
      item.by = "check";
      item.evidence = `${found.map((c) => c.name).join(" and ")} passed after round ${r.n}.`;
    } else if (item.state === "done" && item.by === "check") {
      item.state = "open";
      item.evidence = `${found.find((c) => !c.ok)!.name} failed after round ${r.n}.`;
    }
  }
}

/** Commits what the round left in the copy; the round's commit ("" when nothing changed) and how much changed. */
async function commit(e: Entry, r: LoopRound, folder: string) {
  const answer = readChat(e.chatId)?.messages.findLast((x) => x.role === "assistant" && x.at >= r.startedAt - 1000);
  const wrote =
    (answer?.parts || []).flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text.trim()] : [])).at(-1) || "";
  // (What it did, in its own words: what it gave loop_done, else the first sentences of what it wrote last.)
  const plain = wrote
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*|__|`/g, "")
    .split(/(?<=[.!?])\s+/)
    .slice(0, 2)
    .join(" ");
  r.summary = cutTo(e.mine.saidDone || plain || r.summary || "", 280) || undefined;
  // (A project without a .gitignore: what npm installed is never committed.)
  const added = await git(folder, ["add", "-A", "--", ".", ":(exclude,glob)**/node_modules/**"], {}, 180_000);
  if (added.ok && !(await git(folder, ["diff", "--cached", "--quiet"])).ok) {
    const made = await git(
      folder,
      [
        ...(await who(folder)),
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        `Round ${r.n}: ${cutTo((r.summary || "work in progress").split(/(?<=[.!?])\s/)[0], 100)}`,
      ],
      {},
      180_000,
    );
    if (!made.ok) note(r, `its work couldn't be committed (${cutTo(made.err || made.out, 160)})`);
  } else if (!added.ok) note(r, `its work couldn't be committed (${cutTo(added.err || added.out, 160)})`);
  const head = (await git(folder, ["rev-parse", "HEAD"])).out.trim(),
    since = e.mine.head || head;
  r.commit = head && head !== since ? head : "";
  const stat = r.commit ? (await git(folder, ["diff", "--shortstat", since, head])).out : "";
  r.changed = {
    files: Number(/(\d+) files? changed/.exec(stat)?.[1]) || 0,
    added: Number(/(\d+) insertions?/.exec(stat)?.[1]) || 0,
    removed: Number(/(\d+) deletions?/.exec(stat)?.[1]) || 0,
  };
}

/** What the builder did in its browser in this round and what the browser's tools answered, step by step: the tools'
 *  own words (a click, what the console said), not the builder's. */
function browserTrail(e: Entry, r: LoopRound, folder: string): string[] {
  const lines: string[] = [],
    here = pathToFileURL(folder).href.replace(/\/?$/, "/");
  for (const msg of readChat(e.chatId)?.messages || []) {
    if (msg.role !== "assistant" || msg.at < r.startedAt - 1000) continue;
    for (const p of msg.parts || []) {
      if (p.type !== "code" || !/browser_/.test(p.tool) || p.status !== "done") continue;
      const said = (p.output || "")
        .split("\n")
        .filter((l) => l.trim() && !/^\[|^Take a picture|^Measure/.test(l))
        .slice(0, 3)
        .join(" ")
        .split(here)
        .join("");
      lines.push(cutTo(`${p.label}${said ? ` → ${said}` : ""}`, 260));
    }
  }
  return lines.slice(-36);
}

/** After the builder's turn: its work is committed, and what can be checked without an opinion is. */
async function check(e: Entry, r: LoopRound) {
  const folder = placeOf(e),
    signal = e.ctrl!.signal;
  set(e, "checking");
  doing(e, `Round ${r.n}: committing its work and running the project's checks`);
  await commit(e, r, folder);
  save(e);
  const checks: LoopCheck[] = [],
    outputs: Record<string, string> = {};
  const run = async (name: string, cmd: string, minutes: number) => {
    if (signal.aborted) throw new Stopped();
    const res = await command(cmd, folder, minutes * 60_000, { signal });
    if (signal.aborted) throw new Stopped();
    outputs[name] = tail(res.out, 3000);
    // (In a few lines: the end of what it wrote; of one that failed, the lines that say what failed first.)
    const lines = res.out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      told = res.ok
        ? []
        : lines
            .filter((l) =>
              /^(not ok|✖|✗|×|FAIL|Error|error)\b|\b(failed|Error:|error TS\d+|AssertionError|expected)\b/.test(l),
            )
            .slice(0, 5);
    checks.push({
      name,
      ok: res.ok,
      detail: res.late
        ? `“${cmd}” didn't finish within ${minutes} minutes.`
        : cutTo([...new Set([...told, ...lines.slice(told.length ? -3 : -8)])].join(" ⏎ "), 620) ||
          (res.ok ? "It passed." : "It failed without saying why."),
    });
  };
  let pkg: any = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
  } catch {
    /* not a node project */
  }
  if (pkg && typeof pkg === "object") {
    const scripts: Record<string, unknown> = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
    const has = (s: string) => typeof scripts[s] === "string" && !!(scripts[s] as string).trim();
    if (
      (has("test") || has("build") || has("typecheck")) &&
      (Object.keys(pkg.dependencies || {}).length || Object.keys(pkg.devDependencies || {}).length) &&
      !fs.existsSync(path.join(folder, "node_modules"))
    ) {
      const res = await command("npm install --no-audit --no-fund", folder, 6 * 60_000, { signal });
      if (!res.ok) checks.push({ name: "install", ok: false, detail: cutTo(tail(res.out, 500), 520) });
    }
    if (has("test") && !/no test specified/i.test(String(scripts.test))) await run("tests", "npm test", 6);
    if (has("typecheck")) await run("typecheck", "npm run typecheck", 5);
    if (has("build")) await run("build", "npm run build", 8);
  } else if (fs.existsSync(path.join(folder, "Cargo.toml"))) await run("tests", "cargo test", 12);
  else if (fs.existsSync(path.join(folder, "go.mod"))) await run("tests", "go test ./...", 8);
  else if (
    fs.existsSync(path.join(folder, "pyproject.toml")) &&
    (fs.existsSync(path.join(folder, "tests")) || fs.existsSync(path.join(folder, "test")))
  )
    await run("tests", "python -m pytest -q", 8);
  if (signal.aborted) throw new Stopped();
  r.checks = checks;
  doing(e, `Round ${r.n}: looking at the page it built`);
  checks.push(...(await lookAtPages(e, r, folder, pkg, outputs).catch((): LoopCheck[] => [])));
  if (signal.aborted) throw new Stopped();
  e.outputs = outputs;
  if (browserTrail(e, r, folder).length) e.mine.looked = true;
  tickByChecks(e, r);
  save(e);
}

// ---- Judge ---------------------------------------------------------------------------------------------------------------

const JUDGE = `You are an independent reviewer of a piece of software work. You are given the goal, the checklist of what "done" means, the results of automatic checks, everything that was changed (the diff against where the work started), what the browser's tools answered when the result was used in a browser, and screenshots of it. You did not build it and you are not told what its builder thinks.

Look for what is missing or broken, and be fair about it. Trust the checks over your own impression: a failing test, a page that doesn't load or an error in the console outweighs how the code reads. An item is done when something concrete shows it, and the code itself is such a thing: when the diff plainly does what the item says and no check, answer of the browser or screenshot contradicts it, the item is done (name the file). Ask for a screenshot only for what can only be seen, like layout and looks. Don't ask for proof of the same thing twice, and don't ask for more proof of what the code already shows.

An item marked [accepted in an earlier round] stays done. Un-tick it only when this round's changes broke it: then give "done": false and add "broken": "what exactly broke, and what shows it". That it isn't shown again is never a reason.

Observations about how a page looks may have been there before the work began: count them only when the goal is about the look, or when they are said to be new.

Answer with JSON only:
{"items": [{"id": "i1", "done": true, "evidence": "one sentence: what shows it, or what is wrong or missing"}], "missing": ["what is still missing or broken, the most important first, each concrete enough to act on"]}
One entry in "items" for every item of the checklist, no others. "missing" lists only what keeps an item from being met, or a check from passing; it is empty when everything is met.

When you can't decide an item without reading a file as it is now (one the diff doesn't show, or shows cut), add "look": ["path", …] with up to 4 paths from the list of files: you are then asked once more, with those files. Only when it would change your verdict.`;

/** A judge's reason that is about proof, not about the work: nothing is said to be wrong, only not shown. */
const PROOF =
  /\b(no|without|lacks?|missing|needs?|requires?|provide|insufficient) (direct |visual |concrete |further |more |any )*(evidence|proof|screenshot|picture|demonstration|verification|confirmation)|\bnot (been |yet |be )*(shown|demonstrated|verified|confirmed|captured|proven|visible|evidenced|seen)|\b(can'?t|cannot|could not|couldn'?t|unable to) (be )?(see|seen|confirm|confirmed|verify|verified|tell|determine|determined)|\bunverified|\bunconfirmed|\b(isn'?t|wasn'?t|aren'?t|weren'?t|is not|was not) (shown|demonstrated|captured|verified|visible|confirmed)|\bwould (show|confirm|prove)|\bno (screenshot|picture|test|run) (shows|showing|confirms|demonstrates|of)|\btruncated|\bcut off in the diff/i;

/** Whether the judge looks after this round. */
function judgeDue(e: Entry, r: LoopRound): boolean {
  const L = e.loop,
    m = e.mine;
  if (e.timeUp) return false;
  const at = L.rounds.findLastIndex((x) => x.verdict),
    open = L.items.filter((i) => i.state === "open");
  // (Nothing new since it last looked, neither work nor a look at it in the browser nor a change to the list: it
  // would only say the same again.)
  if (at >= 0 && !m.edited && !m.looked && !L.rounds.slice(at + 1).some((x) => x.commit)) return false;
  return (
    r.n % Math.max(1, L.judgeEvery) === 0 ||
    !!m.saidDone ||
    open.every((i) => m.claims[i.id]) ||
    r.n >= L.maxRounds ||
    m.nudge?.round === r.n
  );
}

/** What's left out of the diff the judge reads: lock files and what's generated. */
const GENERATED = [
  "**/package-lock.json",
  "**/*.lock",
  "**/pnpm-lock.yaml",
  "**/*.min.*",
  "**/*.svg",
  "**/*.map",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/coverage/**",
  "**/*.snap",
];
/** How much of the diff the judge is given, in characters. */
const DIFF_CAP = 60_000;

/** What the judge is given, as one message (and the round's pictures). */
async function judgeInput(
  e: Entry,
  r: LoopRound,
  folder: string,
): Promise<{ text: string; images: Picture[]; files: (paths: unknown) => string }> {
  const L = e.loop,
    chat = readChat(e.chatId),
    base = chat?.place?.base || "";
  // (What the project keeps from the model is kept from the judge, too.)
  const scope = chat ? scopeOf(chat, folder) : null,
    kept = (file: string) => !!scope && hidden(scope, file);
  const items = L.items.filter((i) => i.state !== "dropped" && !(i.by === "person" && i.state === "done"));
  const [stat, diff, files] = await Promise.all([
    base ? git(folder, ["diff", "--stat=120", base, "HEAD"]) : null,
    base
      ? git(folder, ["diff", "--no-color", base, "HEAD", "--", ".", ...GENERATED.map((g) => `:(exclude,glob)${g}`)])
      : null,
    git(folder, ["ls-files"]),
  ]);
  // The whole diff of the loop so far, up to a generous length (a judge reads fast): the files that carry the work
  // first (source before tests, notes and settings; of those the most changed first), each whole unless it alone is
  // huge. What doesn't fit is named, so the judge can ask to read it.
  const fileOf = (p: string) => /^diff --git a\/(.+?) b\//.exec(p)?.[1] || "";
  const weight = (f: string) =>
    /\.(md|txt|json|ya?ml|toml|lock|snap)$/i.test(f)
      ? 2
      : /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(f)
        ? 1
        : 0;
  const parts = (diff?.out || "")
    .split(/^(?=diff --git )/m)
    .filter(Boolean)
    .map((p) =>
      kept(fileOf(p))
        ? `${p.split("\n")[0]}\n(Not shown: this file is kept from the models by the project's settings.)\n`
        : p,
    )
    .sort((x, y) => weight(fileOf(x)) - weight(fileOf(y)) || y.length - x.length);
  let patch = "";
  const out: string[] = [];
  for (const p of parts) {
    const room = DIFF_CAP - patch.length;
    if (p.length <= room) patch += p;
    else if (room > 6000 && !out.length) {
      patch += `${p.slice(0, p.lastIndexOf("\n", room - 200) + 1)}… (cut here: ${(p.length - room).toLocaleString()} more characters of this file's changes)\n`;
      out.push(`${fileOf(p)} (its end)`);
    } else out.push(fileOf(p));
  }
  const names = files.out.split("\n").filter(Boolean);
  const shots = (r.shots || []).slice(-3),
    images: Picture[] = [];
  for (const s of shots) {
    try {
      const b = fs.readFileSync(path.join(dirOf(e.chatId), "shots", s.name));
      if (b.length < 3e6) images.push({ type: "image/png", data: b.toString("base64") });
    } catch {
      /* it's gone */
    }
  }
  const trail = browserTrail(e, r, folder);
  const checks = (r.checks || []).map(
    (c) =>
      `- ${c.name}: ${c.name.startsWith("look ") ? (c.ok ? "what was measured" : "NEW FINDINGS") : c.ok ? "passed" : "FAILED"}\n${(e
        .outputs?.[c.name]
        ? tail(e.outputs[c.name], c.ok ? 500 : 2500)
        : c.detail || ""
      )
        .split("\n")
        .map((l) => `    ${l}`)
        .join("\n")}`,
  );
  const text = [
    `The goal:\n\n${L.goal.trim()}`,
    `The checklist:\n${items.map((i) => `${i.id}: ${i.text}${i.state === "done" && i.by === "judge" ? "  [accepted in an earlier round]" : ""}`).join("\n")}`,
    `Automatic checks after round ${r.n}:\n${checks.length ? checks.join("\n") : "(None could be run: the project has no test or build script, and no page was looked at.)"}`,
    `The project:\n${folderFacts(folder, projectName(e))}`,
    `Its files (${names.length}):\n${names.slice(0, 120).join("\n")}${names.length > 120 ? "\n…" : ""}`,
    `What changed since the work started:\n${stat?.out.trim() || "(nothing)"}`,
    `The diff, all of it${out.length ? ` but for what didn't fit: ${out.join(", ")} (ask to "look" at a file you need)` : ""}:\n${patch || "(nothing)"}`,
    ...(trail.length
      ? [
          `What was done in the builder's browser this round, and what the browser's tools answered (their own words, in order):\n${trail.map((l) => `- ${l}`).join("\n")}`,
        ]
      : []),
    images.length
      ? `${images.length} screenshot${images.length === 1 ? " is" : "s are"} attached: ${shots
          .slice(0, images.length)
          .map((s, i) => `${i + 1}. ${s.of}`)
          .join("; ")}.`
      : "No screenshots were taken: what can only be seen (layout, looks) isn't shown by anything here.",
  ].join("\n\n");
  /** The files the judge asked to read, as they are now (the project's own, a few, each cut to its start). */
  const read = (paths: unknown) =>
    (Array.isArray(paths) ? paths : [])
      .map((x) =>
        String(x || "")
          .replace(/\\/g, "/")
          .replace(/^\.\//, ""),
      )
      .filter((f) => names.includes(f) && !kept(f))
      .slice(0, 4)
      .map((f) => {
        let body = "";
        try {
          body = fs.readFileSync(path.join(folder, f), "utf8");
        } catch {
          return `--- ${f}: it can't be read.`;
        }
        return `--- ${f}${body.length > 9000 ? ` (its first 9,000 of ${body.length.toLocaleString()} characters)` : ""}\n${body.slice(0, 9000)}`;
      })
      .join("\n\n");
  return { text, images, files: read };
}

/** The judge looks. True: everything on the list is met (and, when another model gives the final verdict, it agrees). */
async function judge(e: Entry, r: LoopRound): Promise<boolean> {
  const L = e.loop,
    m = e.mine,
    folder = placeOf(e);
  const input = await judgeInput(e, r, folder);
  // (What's measured of a page's looks is for the judge to weigh: alone it doesn't keep the work from being done.)
  const failing = (r.checks || []).filter((c) => !c.ok && !c.name.startsWith("look "));
  const first = L.judge || m.model;
  // (Whether this round changed the work at all: without that, nothing that was met can have broken.)
  const touched = !!r.commit && (r.changed?.added || 0) + (r.changed?.removed || 0) > 0;
  /** One model's verdict, put on the list. Null: its answer couldn't be read. */
  const verdictOf = async (model: string): Promise<boolean | null> => {
    let pictures = input.images;
    const said = await attempts(e, "The judge's model", async (n) => {
      await strataGate(e, model);
      set(e, "judging");
      doing(
        e,
        `Round ${r.n}: ${model === first ? "the judge" : "the judge of the final verdict"} is looking at ${input.images.length ? `${input.images.length} screenshot${input.images.length === 1 ? "" : "s"}, ` : ""}the checks and the changes`,
      );
      // (A model that can't read pictures refuses the request: asked again without them.)
      if (n === 2) pictures = [];
      let more = "",
        out: any = null;
      // (An answer that can't be read is asked for once more; so is one that wants to read files first, with them.)
      for (let k = 0, looked = false; k < 3; k++) {
        const text =
          (pictures.length
            ? input.text
            : input.text.replace(/\d+ screenshots? (is|are) attached[^\n]*/, "No screenshots could be shown to you.")) +
          more;
        out = jsonIn(
          await ask(
            e,
            model,
            [
              { role: "system", content: JUDGE },
              { role: "user", content: text, ...(pictures.length ? { images: pictures } : {}) },
            ],
            15,
          ),
        );
        const files = !looked && Array.isArray(out?.look) && out.look.length ? input.files(out.look) : "";
        if (files) {
          looked = true;
          more = `\n\nThe files you asked to read, as they are now (this is your last look: answer without "look"):\n\n${files}`;
          continue;
        }
        if (Array.isArray(out?.items)) return out;
      }
      return Array.isArray(out?.items) ? out : null;
    });
    if (!said) return null;
    const by = new Map<string, any>(
      said.items.filter((x: any) => x && typeof x.id === "string").map((x: any) => [x.id.trim(), x]),
    );
    for (const item of L.items) {
      // (Not the judge's: what the person ticked or dropped, and what a check shows.)
      if (
        item.state === "dropped" ||
        (item.by === "person" && item.state === "done") ||
        (item.by === "check" && item.state === "done")
      )
        continue;
      const v = by.get(item.id);
      if (!v) continue;
      let evidence = cutTo(String(v.evidence || ""), 400);
      // What the judge once found met stays met, unless a check fails now, or this round changed the work and the
      // judge names what broke. "It isn't shown again" un-ticks nothing.
      if (item.state === "done" && item.by === "judge" && !(v.done === true && evidence)) {
        const broken = cutTo(typeof v.broken === "string" ? v.broken : "", 400);
        if (!failing.length && !(touched && broken && !PROOF.test(broken))) continue;
        evidence = broken || evidence;
      }
      item.state = v.done === true && evidence ? "done" : "open";
      item.evidence = evidence || "The judge gave nothing that shows it.";
      item.by = "judge";
      if (item.state === "open") delete m.claims[item.id];
    }
    const open = L.items.filter((i) => i.state === "open"),
      done = !open.length && !failing.length;
    const missing = done
      ? []
      : [
          ...failing.map((c) => `The check “${c.name}” fails: ${cutTo(c.detail || "", 200)}`),
          // (Without what it says of items that are met and stay so.)
          ...(Array.isArray(said.missing) ? said.missing : [])
            .map((x: unknown) => cutTo(String(x || ""), 400))
            .filter(Boolean)
            .filter((x: string) => {
              const ids = (x.match(/\b[ip]\d+\b/g) || []).filter((id) => L.items.some((i) => i.id === id));
              return !ids.length || ids.some((id) => L.items.find((i) => i.id === id)?.state === "open");
            }),
        ].slice(0, 10);
    // (It named nothing, though items are open: they are what's missing.)
    if (!done && missing.length === failing.length)
      missing.push(...open.slice(0, 8).map((i) => `${i.text}${i.evidence ? ` (${i.evidence})` : ""}`));
    r.verdict = { by: model, done, missing, at: Date.now() };
    save(e);
    return done;
  };
  let done = await verdictOf(first);
  // Everything met, says the round's judge: the model for the final verdict looks at the same before it's "done".
  if (done && L.finalJudge && L.finalJudge !== first) {
    const last = await verdictOf(L.finalJudge);
    if (last === null) note(r, "the final judge's answer couldn't be read: the round's judge stands");
    else done = last;
  }
  if (done === null) {
    note(r, "the judge's answer couldn't be read");
    return false;
  }
  m.opens.push(
    L.items
      .filter((i) => i.state === "open")
      .map((i) => i.id)
      .sort()
      .join(" "),
  );
  m.opens.splice(0, Math.max(0, m.opens.length - 6));
  // (Open only for want of proof, nothing said to be wrong: counted, see `arguing`.)
  const open = L.items.filter((i) => i.state === "open");
  m.proof = open.length && !failing.length && open.every((i) => PROOF.test(i.evidence || "")) ? (m.proof || 0) + 1 : 0;
  delete m.edited;
  delete m.looked;
  return done;
}

// ---- The loop itself -----------------------------------------------------------------------------------------------------

/** Why it gets nowhere, when it does: two rounds in a row that changed nothing, or three verdicts in a row with the
 *  same items still open. */
function stalled(e: Entry): string {
  const done = e.loop.rounds.filter((x) => x.endedAt),
    last = done.slice(-2),
    opens = e.mine.opens.slice(-3);
  if (last.length === 2 && last.every((x) => !x.commit)) return "The last two rounds changed nothing.";
  if (opens.length === 3 && opens[0] && opens.every((o) => o === opens[0]))
    return "The judge found the same items unmet three times in a row.";
  return "";
}

/** It is only arguing about proof: the round changed next to nothing, every check that counts passes, and for two
 *  verdicts in a row the items still open were open for want of proof, not because something is wrong. */
function arguing(e: Entry, r: LoopRound): boolean {
  const tiny = !r.commit || (r.changed?.added || 0) + (r.changed?.removed || 0) < 10;
  return tiny && (e.mine.proof || 0) >= 2 && !(r.checks || []).some((c) => !c.ok && !c.name.startsWith("look "));
}

/** Why no further round starts, when none does. */
function over(e: Entry): string {
  const L = e.loop,
    open = L.items.filter((i) => i.state === "open").length,
    rest = open ? ` ${open} item${open === 1 ? " is" : "s are"} still open.` : "";
  tally(e);
  if (e.mine.finished) {
    L.likelyDone = true;
    return "It looks finished: the last rounds changed almost nothing and only gathered proof. Review it; resume if something's really missing.";
  }
  if (e.mine.stuck) return e.mine.stuck;
  if (L.rounds.length >= L.maxRounds) return `It used its ${L.maxRounds} round${L.maxRounds === 1 ? "" : "s"}.${rest}`;
  if (L.workedMinutes >= L.maxMinutes)
    return `It used its ${L.maxMinutes} minute${L.maxMinutes === 1 ? "" : "s"} of work.${rest}`;
  return "";
}

/** Pause was asked: here is where it takes effect (the driver ends; resume starts one that goes on from here). */
function pauseHere(e: Entry) {
  if (!e.loop.pausing) return;
  delete e.loop.pausing;
  set(e, "paused");
  throw new Stopped();
}

async function drive(e: Entry) {
  const L = e.loop,
    m = e.mine;
  try {
    if (!L.items.some((i) => !i.own)) {
      pauseHere(e);
      set(e, "planning");
      await plan(e);
    }
    if (!L.rounds.length) await lookBefore(e);
    for (;;) {
      let r = L.rounds.at(-1);
      if (!r || r.endedAt) {
        pauseHere(e);
        const why = over(e);
        if (why) return set(e, "stopped", why);
        placeOf(e);
        r = { n: L.rounds.length + 1, startedAt: Date.now() };
        L.rounds.push(r);
        m.phase = "build";
        delete m.saidDone;
        delete e.timeUp;
      } else if (e.cut) note(r, "cut off by a restart of the server, and gone on with");
      if (m.phase !== "check" && m.phase !== "judge") {
        pauseHere(e);
        await build(e, r);
        m.phase = "check";
        save(e);
      }
      e.cut = false;
      if (m.phase === "check") {
        await check(e, r);
        m.phase = "judge";
        save(e);
      }
      if (judgeDue(e, r)) {
        pauseHere(e);
        if (await judge(e, r)) {
          r.endedAt = Date.now();
          delete m.phase;
          return set(e, "done");
        }
      }
      r.endedAt = Date.now();
      delete m.phase;
      // It only argues about proof any more: it looks finished, and the person is to look.
      // (A round that wasn't judged because it brought nothing new counts as one more that only argued.)
      if (!r.verdict && m.proof && !r.commit) m.proof++;
      if (arguing(e, r)) m.finished = true;
      // It gets nowhere: the next round is told to change its approach; when that one gets nowhere either, it stops.
      const why = stalled(e);
      if (!why) delete m.nudge;
      else if (m.nudge?.round === r.n)
        m.stuck = `It got stuck: ${why.replace(/\.$/, "")}, and a round that was told to change its approach didn't help.`;
      else m.nudge = { round: r.n + 1, why };
      save(e);
    }
  } catch (err) {
    if (err instanceof Stopped || e.ctrl?.signal.aborted) return;
    set(
      e,
      "failed",
      err instanceof Failed
        ? err.message
        : `Something went wrong in the loop itself: ${cutTo(String((err as Error)?.message || err), 300)}`,
    );
  }
}

/** Starts the loop's driver, unless it has one (here, or in another server on the same data). False: another has it. */
function start(e: Entry): boolean {
  if (e.driving) {
    // (One that was told to end and isn't through yet: the new one starts when it is.)
    if (e.ctrl?.signal.aborted)
      void e.over?.then(() => {
        if (ACTIVE.includes(e.loop.status)) start(e);
      });
    return true;
  }
  if (!lock(e)) return false;
  e.driving = true;
  e.ctrl = new AbortController();
  if (WORKING.includes(e.loop.status)) e.workSince = Date.now();
  e.over = drive(e).finally(() => {
    tally(e);
    e.workSince = 0;
    e.driving = false;
    unlock(e);
  });
  return true;
}

/** The loops that were under way when the server stopped are taken up again (once it knows its own port, which the
 *  builder's tools are reached at). */
function takeUp() {
  if (!ports.api) return void setTimeout(takeUp, 500).unref();
  // (What's kept for chats that were deleted meanwhile, their pictures above all, goes.)
  try {
    for (const name of fs.readdirSync(LOOPS))
      if (/^[\w-]{6,40}$/.test(name) && !readChat(name))
        fs.rmSync(path.join(LOOPS, name), { recursive: true, force: true });
  } catch {
    /* none yet */
  }
  for (const chat of allChats()) {
    if (
      !chat.loop ||
      !(ACTIVE.includes(chat.loop.status) || chat.loop.status === "paused") ||
      entries.get(chat.id)?.driving
    )
      continue;
    const e = entryOf(chat.id);
    if (!e || e.loop.status === "paused") continue;
    const r = e.loop.rounds.at(-1);
    e.cut = !!r && !r.endedAt;
    if (start(e))
      console.log(`Keep going: “${chat.title}” is taken up again (${e.loop.status}, round ${e.loop.rounds.length}).`);
  }
}
setTimeout(takeUp, 1500).unref();

// ---- The routes ----------------------------------------------------------------------------------------------------------

const num = (v: unknown, min: number, max: number, or: number) =>
  Number.isFinite(Number(v)) && v !== null && v !== "" && v !== undefined
    ? Math.max(min, Math.min(max, Math.round(Number(v))))
    : or;

/** The limits and the judges, as a start or a change gives them; a string: what's wrong. */
function settings(
  b: any,
  L: Pick<LoopState, "maxRounds" | "maxMinutes" | "judgeEvery" | "judge" | "finalJudge" | "quiet">,
): string {
  for (const k of ["judge", "finalJudge"] as const) {
    if (b?.[k] === undefined) continue;
    if (typeof b[k] !== "string" || (b[k] && !findModel(b[k])))
      return `The model for ${k === "judge" ? "the judge" : "the final verdict"} isn't one that's set up.`;
    L[k] = b[k];
  }
  L.maxRounds = num(b?.maxRounds, 1, 200, L.maxRounds);
  L.maxMinutes = num(b?.maxMinutes, 1, 7 * 24 * 60, L.maxMinutes);
  L.judgeEvery = num(b?.judgeEvery, 1, 20, L.judgeEvery);
  if (typeof b?.quiet === "boolean") L.quiet = b.quiet;
  return "";
}

/** POST /api/loop/start. */
async function begin(b: LoopStart): Promise<{ status: number; body: object }> {
  const goal = String(b?.text || "")
    .trim()
    .slice(0, 40_000);
  if (!goal) return { status: 400, body: { error: "Say what it should build first." } };
  const project = readProject(String(b?.project || ""));
  if (!project) return { status: 404, body: { error: "That project isn't there (anymore)." } };
  const model = String(b?.model || project.defaults.model || readSettings().ai.defaultModel || ""),
    found = findModel(model);
  if (!found) return { status: 400, body: { error: "Pick a model first." } };
  if (!canCode(found.provider))
    return {
      status: 400,
      body: {
        error: `${found.provider.name} can't work in a folder: Keep going needs a model from your Claude plan, Strata, Ollama (on this computer or another), an Anthropic key or OpenRouter.`,
      },
    };
  const L: LoopState = {
    goal,
    status: "planning",
    items: [],
    rounds: [],
    assumptions: [],
    questions: [],
    maxRounds: LOOP_DEFAULTS.maxRounds,
    maxMinutes: LOOP_DEFAULTS.maxMinutes,
    judgeEvery: LOOP_DEFAULTS.judgeEvery,
    judge: "",
    finalJudge: "",
    quiet: LOOP_DEFAULTS.quiet,
    startedAt: Date.now(),
    workedMinutes: 0,
  };
  const wrong = settings(b, L);
  if (wrong) return { status: 400, body: { error: wrong } };
  let chatId: string;
  // (Refused in plain words when the folder isn't a git repository with a commit: there is nothing to copy, and
  // nowhere to commit the rounds to.)
  try {
    chatId = await newProjectChat(project.id, { model, allow: "loop", place: "worktree", title: cutTo(goal, 60) });
  } catch (err) {
    return {
      status: Number((err as any)?.status) || 500,
      body: {
        error: String((err as Error)?.message || err).replace(
          "so a chat can't get a copy of its own. Start it in the folder itself, or run",
          "and Keep going works in a copy of its own, committing every round. Run",
        ),
      },
    };
  }
  const chat = readChat(chatId);
  if (!chat) return { status: 500, body: { error: "The chat couldn't be made." } };
  const images = (Array.isArray(b.images) ? b.images : [])
    .filter((i) => /^image\/(jpeg|png|webp|gif)$/.test(i?.type) && typeof i?.data === "string" && i.data.length < 8e6)
    .slice(0, 6)
    .map((i) => ({ type: i.type, data: i.data }));
  chat.loop = L;
  if (L.quiet) chat.quiet = true;
  // The ask stands in the chat as the person's own first message. (Only for the page: the model reads it in every
  // round's message, so it isn't in what the model is sent of the conversation.)
  chat.messages.push({ role: "user", text: goal, ...(images.length ? { images } : {}), at: Date.now() });
  writeChat(chat);
  const e: Entry = {
    chatId,
    loop: L,
    mine: {
      model,
      says: [],
      claims: {},
      opens: [],
      ...(images.length ? { images } : {}),
      ...(b.maxRounds !== undefined && b.maxRounds !== null ? { roundsGiven: true } : {}),
    },
    driving: false,
    workSince: 0,
  };
  entries.set(chatId, e);
  save(e);
  start(e);
  return { status: 200, body: { chatId } };
}

/** PATCH: the person's changes to the list and the limits. The items sent are changed or added (one without an id
 *  that's on the list is new, and the person's own); the others stay as they are. */
function change(e: Entry, b: any): string {
  const L = e.loop,
    wrong = settings(b, L);
  if (wrong) return wrong;
  if (b?.items !== undefined) {
    if (!Array.isArray(b.items) || b.items.length > 60) return "The list is up to 60 items.";
    for (const x of b.items) {
      const text = cutTo(String(x?.text || ""), 500),
        state: LoopItem["state"] | undefined =
          x?.state === "open" || x?.state === "done" || x?.state === "dropped" ? x.state : undefined;
      const had = L.items.find((i) => i.id === x?.id);
      if (!had) {
        if (!text || state === "dropped") continue;
        if (L.items.length >= 60) return "The list is up to 60 items.";
        let k = 1;
        while (L.items.some((i) => i.id === `p${k}`)) k++;
        L.items.push({ id: `p${k}`, text, state: state || "open", own: true, by: "person" });
      } else if (state === "dropped" && had.own) L.items.splice(L.items.indexOf(had), 1);
      else {
        if ((!text || text === had.text) && (!state || state === had.state)) continue;
        if (text && text !== had.text) {
          had.text = text;
          if (!state && had.state === "done") had.state = "open";
        }
        if (state && state !== had.state) {
          had.state = state;
          if (state === "open") delete had.evidence;
          else had.evidence = state === "done" ? "Ticked by the person." : "Taken off the list by the person.";
        }
        had.by = "person";
        delete e.mine.claims[had.id];
      }
      e.mine.edited = true;
    }
  }
  save(e);
  return "";
}

/** Stop: the turn that runs is ended, what it wrote so far is committed, and the loop is "stopped". */
async function stop(e: Entry) {
  const L = e.loop,
    r = L.rounds.at(-1);
  if (!ACTIVE.includes(L.status) && L.status !== "paused") return;
  const was = e.driving;
  e.ctrl?.abort();
  stopRun(e.chatId);
  set(e, "stopped", "You stopped it.");
  if (r && !r.endedAt) {
    if (was) await runDone(e.chatId, AbortSignal.timeout(15_000));
    try {
      if (e.mine.phase !== "judge") await commit(e, r, placeOf(e));
    } catch {
      /* its copy is gone */
    }
    note(r, "stopped");
    r.endedAt = Date.now();
    delete e.mine.phase;
    save(e);
  }
}

/** Resume: a paused loop goes on; one that stopped on a limit or failed is taken up again, with more rounds and
 *  minutes when it had used its own (as many as asked, else a few). A string: why not. */
function resume(e: Entry, b: any): string {
  const L = e.loop,
    m = e.mine;
  if (L.pausing) {
    delete L.pausing;
    save(e);
    return "";
  }
  if (ACTIVE.includes(L.status))
    return e.driving || start(e) ? "" : "Another Archmarshal on this computer is running this loop.";
  if (L.status === "done" && !L.items.some((i) => i.state === "open"))
    return "It is done: everything on its list is met. Add what's missing to the list to send it on.";
  const wrong = settings({ maxRounds: b?.maxRounds, maxMinutes: b?.maxMinutes }, L);
  if (wrong) return wrong;
  tally(e);
  if (L.rounds.filter((r) => r.endedAt).length >= L.maxRounds) L.maxRounds = L.rounds.length + 3;
  if (L.workedMinutes >= L.maxMinutes) L.maxMinutes = Math.ceil(L.workedMinutes) + 30;
  delete m.stuck;
  delete m.nudge;
  m.opens = [];
  delete m.finished;
  delete m.proof;
  delete L.likelyDone;
  delete e.timeUp;
  delete e.crawl;
  // (It says the step it goes on with; the driver, started after, says what it's really at a moment later.)
  const r = L.rounds.at(-1),
    open = r && !r.endedAt,
    was = { status: L.status, why: L.why };
  set(
    e,
    !L.items.some((i) => !i.own)
      ? "planning"
      : open && m.phase === "check"
        ? "checking"
        : open && m.phase === "judge"
          ? "judging"
          : "building",
  );
  if (start(e)) return "";
  set(e, was.status, was.why);
  return "Another Archmarshal on this computer is running this loop.";
}

/** /api/loop/… False: not one of them. */
export async function handleLoop(
  method: string,
  p: string,
  body: any,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b));
  };
  const rest = p.slice("/api/loop".length).split("/").filter(Boolean).map(decodeURIComponent);
  if (method === "POST" && rest.length === 1 && rest[0] === "start") {
    const r = await begin(body || {});
    json(r.status, r.body);
    return true;
  }
  if (method === "GET" && rest.length === 1 && rest[0] === "watch") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    // (First the loops that are under way, so a page that just opened has them.)
    for (const e of entries.values())
      if (ACTIVE.includes(e.loop.status) || e.loop.status === "paused")
        res.write(`data: ${JSON.stringify({ chatId: e.chatId, loop: e.loop })}\n\n`);
    res.write(": ready\n\n");
    pages.add(res);
    const beat = setInterval(() => {
      try {
        res.write(": beat\n\n");
      } catch {
        /* gone */
      }
    }, 20_000);
    req.on("close", () => {
      clearInterval(beat);
      pages.delete(res);
    });
    return true;
  }
  if (!rest.length || rest.length > 3) return false;
  const e = entryOf(rest[0]);
  if (method === "GET" && rest.length === 3 && rest[1] === "shot") {
    // (A chat without a loop has pictures too, when it looked at a page.)
    const file =
      /^[\w-]{1,60}\.png$/.test(rest[2]) && /^[\w-]{6,40}$/.test(rest[0])
        ? path.join(dirOf(rest[0]), "shots", rest[2])
        : "";
    if (!file || !fs.existsSync(file)) {
      json(404, { error: "That picture isn't there (anymore)." });
      return true;
    }
    res
      .writeHead(200, { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" })
      .end(fs.readFileSync(file));
    return true;
  }
  if (!e) {
    json(404, { error: "That chat has no loop." });
    return true;
  }
  const L = e.loop;
  if (method === "GET" && rest.length === 1) {
    tally(e);
    json(200, L);
    return true;
  }
  if (method === "PATCH" && rest.length === 1) {
    const wrong = change(e, body || {});
    json(wrong ? 400 : 200, wrong ? { error: wrong } : L);
    return true;
  }
  if (method !== "POST" || rest.length !== 2) return false;
  if (rest[1] === "pause") {
    // (The step that runs is let finish: until then it says `pausing`. One that only waits is paused at once.)
    if (ACTIVE.includes(L.status)) {
      if (e.driving && L.status !== "holding") {
        L.pausing = true;
        save(e);
      } else {
        e.ctrl?.abort();
        set(e, "paused");
      }
    }
    json(200, L);
    return true;
  }
  if (rest[1] === "resume") {
    const wrong = resume(e, body || {});
    json(wrong ? 409 : 200, wrong ? { error: wrong } : L);
    return true;
  }
  if (rest[1] === "stop") {
    await stop(e);
    json(200, L);
    return true;
  }
  if (rest[1] === "say") {
    const text = String(body?.text || "")
      .trim()
      .slice(0, 20_000);
    if (!text) {
      json(400, { error: "Nothing to say." });
      return true;
    }
    // (While the builder works it reads the note at its next break, as any message; otherwise with its next round.)
    if (!(L.status === "building" || L.status === "waiting") || !queueRun(e.chatId, text)) {
      e.mine.says.push(text);
      e.mine.says.splice(0, Math.max(0, e.mine.says.length - 20));
      save(e);
    }
    json(200, { ok: true });
    return true;
  }
  return false;
}
