// Turns that run on the server by themselves (shared/projects.ts, "Runs"): a turn of any chat goes on until it's
// done whether or not a page is watching, so several chats can work at the same time and closing the tab stops
// nothing. Every event of the turn that runs now is kept, so a page that comes (back) gets it from its start and then
// live; and what each chat is doing (working, waiting for the person, stopped with an error) is told to whoever
// watches, for the dots in the left bar.
//
//   POST /api/runs {the same as /api/chat}  → {chatId}        409: that chat is still working
//   GET  /api/runs/:chatId/events           → ndjson: the turn's events from its start, then live, ending with done/error
//   POST /api/runs/:chatId/stop             → {ok}
//   GET  /api/runs                          → ChatRun[]
//   GET  /api/runs/watch                    → server-sent events: a ChatRun whenever one changes
import type http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import type { ChatRun, HelperRun, Queued } from "../shared/projects";
import type { ChatEvent } from "../shared/types";
import type { CodeAllow } from "../shared/code";
import { runTurn, screenOf, type TurnRequest } from "./chat";
import { readChat } from "./store";
import { talkOf } from "./talk";

type Request = TurnRequest & { from?: { chatId: string; title: string } };

/** What the person sent while a turn works, until the model has it. A turn that can be handed messages as they come
 *  (the harness, which reads them at its next break between two steps) says so with `open`; any other takes them
 *  with `next` when it gets to a break of its own. */
export class Inbox {
  queue: Queued[] = [];
  /** Those the harness has been given and hasn't read yet. */
  private handed = new Set<string>();
  private hand?: (q: Queued) => boolean;
  private back?: (id: string) => Promise<boolean>;
  /** Stops what the model is at, so that it goes on with what waits (only a turn that can: the harness). */
  interrupt?: () => void;
  changed = () => {};
  add(q: Queued) {
    this.queue.push(q);
    if (this.hand?.(q)) this.handed.add(q.id);
    this.changed();
  }
  /** The first one waiting, taken (for a turn that asks for them itself). */
  next(): Queued | undefined {
    const q = this.queue.find((x) => !this.handed.has(x.id));
    if (q) this.taken(q.id);
    return q;
  }
  /** The model has it. */
  taken(id: string) {
    this.queue = this.queue.filter((q) => q.id !== id);
    this.handed.delete(id);
    this.changed();
  }
  /** The harness is up: it's given what waits, and what comes. */
  open(hand: (q: Queued) => boolean, back: (id: string) => Promise<boolean>, interrupt: () => void) {
    this.hand = hand;
    this.back = back;
    this.interrupt = interrupt;
    for (const q of this.queue) if (!this.handed.has(q.id) && hand(q)) this.handed.add(q.id);
  }
  /** The harness is through: what it didn't read waits for the next turn. */
  close() {
    this.hand = this.back = this.interrupt = undefined;
    this.handed.clear();
  }
  /** Takes one back (false: the model has it already, or is just taking it). */
  async remove(id: string): Promise<boolean> {
    if (!this.queue.some((q) => q.id === id)) return false;
    if (this.handed.has(id) && !(await this.back?.(id))) return false;
    if (!this.queue.some((q) => q.id === id)) return false;
    this.handed.delete(id);
    this.queue = this.queue.filter((q) => q.id !== id);
    this.changed();
    return true;
  }
  /** Changes one that still waits; null: too late. */
  async edit(id: string, text: string): Promise<Queued | null> {
    const q = this.queue.find((x) => x.id === id);
    if (!q) return null;
    if (this.handed.has(id)) {
      if (!(await this.back?.(id)) || !this.queue.includes(q)) return null;
      this.handed.delete(id);
    }
    q.text = text;
    if (this.hand?.(q)) this.handed.add(id);
    this.changed();
    return q;
  }
}

/** A turn that runs now: its events so far (what a page that comes later is given first), who watches, and what the
 *  person sent meanwhile. `then`: the message it was stopped for ("send now" to a chat that can't be interrupted). */
interface Live {
  chatId: string;
  req: Request;
  events: ChatEvent[];
  watchers: Set<(ev: ChatEvent) => void>;
  cancel: AbortController;
  over: Promise<void>;
  inbox: Inbox;
  then?: Queued;
  stopped?: boolean;
}
const live = new Map<string, Live>();
/** What every chat that has run since the server started is doing. */
const states = new Map<string, ChatRun>();
/** Messages from other chats to a chat that is working: each starts a turn of its own once the one before is through. */
const queued = new Map<string, Request[]>();
const pages = new Set<http.ServerResponse>();
/** How many pages follow along right now (each open window of the app keeps one connection here). */
export const pagesWatching = () => pages.size;

/** That chat already has a turn running (409). */
export class Busy extends Error {
  constructor() {
    super("This chat is still working. Wait for it, or stop it first.");
  }
}

function tell(chatId: string, patch: Partial<ChatRun>) {
  const had = states.get(chatId),
    now: ChatRun = { ...(had || { chatId, state: "idle", since: Date.now() }), ...patch };
  if (patch.doing === undefined && "doing" in patch) delete now.doing;
  if (!now.queue?.length) delete now.queue;
  if (!now.helpers?.length) delete now.helpers;
  if (
    had &&
    had.state === now.state &&
    had.doing === now.doing &&
    had.since === now.since &&
    JSON.stringify(had.queue || []) === JSON.stringify(now.queue || []) &&
    JSON.stringify(had.helpers || []) === JSON.stringify(now.helpers || [])
  )
    return;
  states.set(chatId, now);
  for (const res of pages) {
    try {
      res.write(`data: ${JSON.stringify(now)}\n\n`);
    } catch {
      pages.delete(res);
    }
  }
}

/** A turn's helpers as they stand, from its events: what each is called, whether it works, waits, is through or
 *  failed, and the step it's on (its steps say whose they are with `parent`). `was`: as they were told last. */
export function helpersIn(events: ChatEvent[], was: HelperRun[] = []): HelperRun[] {
  const steps = events.flatMap((e) => (e.type === "code" ? [e.part] : []));
  return steps
    .filter((s) => s.kind === "agent" && (s.tool === "Task" || s.tool === "Agent") && s.status !== "asking")
    .map((s) => {
      const own = steps.filter((x) => x.parent === s.id),
        asks = own.find((x) => x.status === "asking"),
        on = asks || own.findLast((x) => x.status === "running") || own.at(-1);
      const state = s.status === "running" ? (asks ? "waiting" : "working") : s.status === "done" ? "done" : "error",
        had = was.find((x) => x.id === s.id);
      const doing =
        state === "error"
          ? s.note
          : state === "done"
            ? undefined
            : on?.tool === "SubagentHandback"
              ? "Reporting back"
              : on?.label;
      return {
        id: s.id,
        name: (s.name || s.label).slice(0, 100),
        state,
        ...(doing ? { doing: doing.slice(0, 200) } : {}),
        since: had?.state === state ? had.since : Date.now(),
      };
    });
}

/** What an event says the chat is doing. */
function doingOf(run: Live, ev: ChatEvent) {
  const s = states.get(run.chatId);
  if (!s || (s.state !== "working" && s.state !== "waiting")) return;
  if (ev.type === "code") {
    const p = ev.part;
    if (p.kind === "agent" || p.parent) tell(run.chatId, { helpers: helpersIn(run.events, s.helpers) });
    if (p.status === "asking")
      tell(run.chatId, {
        state: "waiting",
        doing:
          p.kind === "question"
            ? "Waiting for your answer"
            : p.kind === "plan"
              ? "Waiting for you to look at its plan"
              : `Waiting for your OK: ${p.label}`,
      });
    else if (p.status === "running") {
      if (s.state !== "waiting") tell(run.chatId, { doing: p.label });
    }
    // (Answered, or done: it works on, unless another step still asks.)
    else if (s.state === "waiting" && !run.events.some((e) => e.type === "code" && e.part.status === "asking"))
      tell(run.chatId, { state: "working", doing: undefined });
  } else if (ev.type === "tool" && ev.part.status === "asking")
    tell(run.chatId, { state: "waiting", doing: `Waiting for your OK: ${ev.part.ask || ev.part.label}` });
  // (One of Archmarshal's own tools was answered, own/tools.ts: it works on.)
  else if (
    ev.type === "tool" &&
    s.state === "waiting" &&
    !run.events.some((e) => (e.type === "tool" || e.type === "code") && e.part.status === "asking")
  )
    tell(run.chatId, { state: "working", doing: ev.part.label });
  else if (s.state === "waiting") return;
  else if (ev.type === "tool" && ev.part.status === "running") tell(run.chatId, { doing: ev.part.label });
  else if (ev.type === "research" && ev.part.status === "running")
    tell(run.chatId, { doing: ev.part.note || "Researching" });
  else if (ev.type === "rate" && ev.doing) tell(run.chatId, { doing: ev.doing });
  else if (ev.type === "text" && s.doing !== "Writing") tell(run.chatId, { doing: "Writing" });
  else if (ev.type === "thinking" && s.doing !== "Thinking" && s.doing !== "Writing")
    tell(run.chatId, { doing: "Thinking" });
}

/** Keeps an event for pages that come later, without the list growing with every word: text is joined to the text
 *  before it, a step's newer state takes the place of its older one, only the last speed is kept. */
function keep(events: ChatEvent[], ev: ChatEvent) {
  const last = events.at(-1);
  if ((ev.type === "text" || ev.type === "thinking") && last?.type === ev.type) {
    events[events.length - 1] = { type: ev.type, delta: last.delta + ev.delta };
    return;
  }
  if (ev.type === "code" || ev.type === "tool" || ev.type === "research") {
    const at = events.findIndex((e) => e.type === ev.type && (e as typeof ev).part.id === ev.part.id);
    if (at >= 0) {
      events[at] = structuredClone(ev);
      return;
    }
    events.push(structuredClone(ev));
    return;
  }
  if (ev.type === "rate" || ev.type === "context") {
    const at = events.findIndex((e) => e.type === ev.type);
    if (at >= 0) events.splice(at, 1);
  }
  events.push(ev);
}

/** Starts a turn without a page; resolves with the chat's id once it has one. Throws when that chat already runs
 *  (Busy), unless it's a message from another chat: that one waits its turn. */
export async function startRun(req: Request, waiting: Queued[] = []): Promise<string> {
  if (req.chatId && live.has(req.chatId)) {
    if (!req.from) throw new Busy();
    queued.set(req.chatId, [...(queued.get(req.chatId) || []), req]);
    return req.chatId;
  }
  const run: Live = {
    chatId: req.chatId || "",
    req,
    events: [],
    watchers: new Set(),
    cancel: new AbortController(),
    over: Promise.resolve(),
    inbox: new Inbox(),
  };
  for (const q of waiting) run.inbox.queue.push(q);
  // (Without the pictures: the list in the left bar is told every change.)
  run.inbox.changed = () => {
    if (run.chatId && live.get(run.chatId) === run) tell(run.chatId, { queue: run.inbox.queue.map((q) => ({ ...q })) });
  };
  let ended = false;
  const send = (ev: ChatEvent) => {
    if (ended) return;
    if (ev.type === "chat" && !run.chatId) {
      run.chatId = ev.id;
      // (Two turns of one chat started in the same moment: the second is told so.)
      if (live.has(run.chatId)) {
        ended = true;
        return;
      }
      live.set(run.chatId, run);
      tell(run.chatId, {
        state: "working",
        since: Date.now(),
        model: req.model,
        doing: undefined,
        ...(req.from?.chatId ? { startedBy: req.from.chatId } : {}),
      });
    }
    if (ev.type === "done" || ev.type === "error") ended = true;
    keep(run.events, ev);
    if (run.chatId) doingOf(run, ev);
    for (const w of run.watchers) w(ev);
  };
  if (run.chatId) {
    live.set(run.chatId, run);
    tell(run.chatId, {
      state: "working",
      since: Date.now(),
      model: req.model,
      doing: undefined,
      ...(req.from?.chatId ? { startedBy: req.from.chatId } : {}),
    });
  }
  // (The turn's first steps, up to naming the chat, happen before this call returns: a turn that can't even start, no
  // model picked, fails here and now.)
  const turn = runTurn(req, send, run.cancel.signal, run.inbox);
  run.inbox.changed();
  if (!run.chatId || live.get(run.chatId) !== run) {
    run.cancel.abort(new Error("Cancelled"));
    await turn.then(
      () => {},
      (e) => {
        if (!run.chatId) throw e;
      },
    );
    throw new Busy();
  }
  const id = run.chatId;
  run.over = turn
    .then(
      () => {
        tell(id, { state: "idle", since: Date.now(), doing: undefined, helpers: undefined });
      },
      (e) => {
        const stopped = run.cancel.signal.aborted;
        tell(
          id,
          stopped
            ? { state: "idle", since: Date.now(), doing: undefined, helpers: undefined }
            : {
                state: "error",
                since: Date.now(),
                doing: String((e as Error).message || e).slice(0, 300),
                helpers: undefined,
              },
        );
        // (A turn that was stopped just ends, as it always did for the page that stopped it.)
        send(stopped ? { type: "done" } : { type: "error", error: (e as Error).message });
      },
    )
    .then(() => {
      ended = true;
      live.delete(id);
      // What the person sent and the turn didn't get to (or was stopped for): the next turn is that, at once. Stopped by
      // the person, too: Stop ends what it's doing, and it goes on with the next message they had waiting (as Claude Code
      // does); the rest of the queue stays behind that one.
      run.inbox.close();
      const rest = [...(run.then ? [run.then] : []), ...run.inbox.queue.filter((q) => q.id !== run.then?.id)];
      tell(id, { queue: undefined });
      if (rest.length) {
        const chat = readChat(id),
          code = run.req.code && chat?.code ? { folder: chat.code.folder, allow: chat.code.allow } : run.req.code;
        const { from: _from, focus: _focus, research: _research, retry: _retry, redo: _redo, ...base } = run.req;
        return void startRun(
          { ...base, chatId: id, text: rest[0].text, images: rest[0].images || [], ...(code ? { code } : {}) },
          rest.slice(1),
        ).catch((e) =>
          tell(id, { state: "error", since: Date.now(), doing: String((e as Error).message || e).slice(0, 300) }),
        );
      }
      // A message from another chat that came meanwhile: its turn starts now.
      const next = queued.get(id)?.shift();
      if (!queued.get(id)?.length) queued.delete(id);
      if (next)
        void startRun(next).catch((e) =>
          tell(id, { state: "error", since: Date.now(), doing: String((e as Error).message || e).slice(0, 300) }),
        );
    });
  return id;
}

/** A chat at work changed the projects (made or renamed one, server/own/projects.ts): said as what it's doing, which
 *  every page hears, and a page reads the list of projects again whenever it hears something (the left bar). */
export function projectsChanged(chatId: string, doing: string) {
  const s = states.get(chatId);
  if (s && (s.state === "working" || s.state === "waiting")) tell(chatId, { doing });
}

/** Something only the pages that follow this chat's turn right now are told (a chat takes the person somewhere,
 *  own/chats.ts go_to): not kept, so a page that comes later never gets it. How many pages got it. */
export function toPage(chatId: string, ev: ChatEvent): number {
  const run = live.get(chatId);
  if (!run) return 0;
  for (const w of run.watchers) w(ev);
  return run.watchers.size;
}

/** The turn that runs now in this chat is the person's own message: not one from another chat, news of a task, or a
 *  round of Keep going. False when nothing runs. */
export function turnByPerson(chatId: string): boolean {
  const run = live.get(chatId);
  return !!run && !run.req.from && !run.req.talk?.news;
}

/** An event for the pages that follow a chat's running turn, kept with its others (one of Archmarshal's own tools
 *  sets a setting the browser keeps, server/own/settings.ts). False: no turn of that chat runs. */
export function tellTurn(chatId: string, ev: ChatEvent): boolean {
  const run = live.get(chatId);
  if (!run) return false;
  keep(run.events, ev);
  for (const w of run.watchers) w(ev);
  return true;
}

/** What each chat that has run is doing. */
export function runStates(): ChatRun[] {
  return [...states.values()];
}

/** Waits until that chat's running turn is through (and the messages that wait behind it); its final answer's text. */
export async function runDone(chatId: string, signal?: AbortSignal): Promise<string> {
  const stopped = new Promise<void>((done) => signal?.addEventListener("abort", () => done(), { once: true }));
  while (!signal?.aborted && (live.has(chatId) || queued.has(chatId)))
    await Promise.race([live.get(chatId)?.over ?? new Promise((r) => setTimeout(r, 50)), stopped]);
  return lastAnswer(chatId);
}

/** A chat's last answer: what it wrote last (after its last step), or why it stopped. */
export function lastAnswer(chatId: string): string {
  const s = states.get(chatId);
  const reply = readChat(chatId)?.messages.findLast((m) => m.role === "assistant");
  const texts = (reply?.parts || []).flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text.trim()] : []));
  const text = texts.at(-1) || "";
  if (s?.state === "error")
    return `${text ? `${text}\n\n` : ""}(This chat stopped with an error: ${s.doing || "unknown"})`;
  return text || "(It ended without writing an answer.)";
}

/** A note for a chat that is working, as if the person had sent it meanwhile (the loop's "say"): the model reads it at
 *  its next break. False: it isn't working. */
export function queueRun(chatId: string, text: string): boolean {
  const run = live.get(chatId);
  if (!run) return false;
  run.inbox.add({ id: crypto.randomUUID(), text, at: Date.now() });
  return true;
}

/** Stops a chat's turn. What the person had waiting behind it stays, and the next of those starts; messages from other
 *  chats that waited are dropped (the person said stop: chats don't go on calling each other). False: it wasn't working. */
export function stopRun(chatId: string): boolean {
  queued.delete(chatId);
  const run = live.get(chatId);
  if (!run) return false;
  run.stopped = true;
  run.cancel.abort(new Error("Cancelled"));
  return true;
}

/** Gives a page the events of the turn that runs now, from its start, then live; ends with it. Nothing runs: "done". */
export function watchRun(chatId: string, req: http.IncomingMessage, res: http.ServerResponse) {
  if (!res.headersSent)
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    });
  const write = (ev: ChatEvent) => {
    try {
      res.write(`${JSON.stringify(ev)}\n`);
    } catch {
      /* the page is gone */
    }
  };
  const run = live.get(chatId);
  if (!run) {
    write({ type: "done" });
    return void res.end();
  }
  for (const ev of run.events) write(ev);
  if (run.events.some((e) => e.type === "done" || e.type === "error")) return void res.end();
  const watcher = (ev: ChatEvent) => {
    write(ev);
    if (ev.type === "done" || ev.type === "error") {
      run.watchers.delete(watcher);
      res.end();
    }
  };
  run.watchers.add(watcher);
  req.on("close", () => run.watchers.delete(watcher));
  res.on("close", () => run.watchers.delete(watcher));
}

/** A turn as a page asks for it (the body of POST /api/chat and /api/runs), checked; or what's wrong with it. */
export function turnOf(b: any): TurnRequest | string {
  // Pictures: a few, as base64 (the page has already made them small).
  const images = (Array.isArray(b?.images) ? b.images : [])
    .filter(
      (i: any) => /^image\/(jpeg|png|webp|gif)$/.test(i?.type) && typeof i?.data === "string" && i.data.length < 8e6,
    )
    .slice(0, 6)
    .map((i: any) => ({ type: i.type as string, data: i.data as string }));
  if (!String(b?.text || "").trim() && !images.length) return "Nothing to send";
  // What the chat is about from now on (an "ask" button on a card): null takes it away, nothing sent leaves it.
  const f = b.focus,
    focus =
      f === null
        ? null
        : typeof f?.app === "string" && typeof f.label === "string"
          ? { app: f.app.slice(0, 40), label: f.label.slice(0, 160), value: f.value }
          : undefined;
  // Code mode: the folder to work in (its full path) and how much may be done there without asking.
  const code =
    typeof b.code?.folder === "string" &&
    b.code.folder.trim() &&
    !b.code.folder.includes("\0") &&
    path.isAbsolute(b.code.folder)
      ? // ("loop", Keep going's own way of working: only for a chat that has a loop.)
        {
          folder: path.resolve(b.code.folder),
          allow: (["ask", "edits", "all", "plan"].includes(b.code.allow) ||
          (b.code.allow === "loop" && typeof b.chatId === "string" && readChat(b.chatId)?.loop)
            ? b.code.allow
            : "ask") as CodeAllow,
        }
      : undefined;
  if (b.code && !code) return "Pick a folder to work in first (its full path).";
  // Conversation mode (talk.ts): the conversation model answers, and never works in the folder itself.
  const talk = talkOf(b);
  // (The settings this browser keeps, for settings_read: a plain object, checked again where it's kept.)
  const browser =
    b.browser && typeof b.browser === "object" && !Array.isArray(b.browser)
      ? { browser: b.browser as Record<string, unknown> }
      : {};
  // (What the window shows: the app in front and what the apps' pages say they show, chat.ts Screen.)
  const screen = screenOf(b),
    seen = screen ? { screen } : {};
  // (A plain chat's mode: its terminals. Code mode's is in `code`.)
  const may = b.allow === "edits" || b.allow === "all" ? { allow: b.allow as "edits" | "all" } : {};
  if (talk)
    return {
      ...may,
      ...(typeof b.chatId === "string" && b.chatId ? { chatId: b.chatId } : {}),
      text: String(b.text || "").slice(0, 200000),
      images,
      model: String(b.model || ""),
      tools: true,
      talk,
      ...browser,
      ...seen,
    };
  return {
    ...may,
    ...browser,
    ...seen,
    ...(typeof b.chatId === "string" && b.chatId ? { chatId: b.chatId } : {}),
    text: String(b.text || "").slice(0, 200000),
    images,
    model: String(b.model || ""),
    tools: b.tools !== false,
    focus,
    research: b.research === true,
    ...(b.retry === true ? { retry: true } : {}),
    ...(Number.isInteger(b.redo) && b.redo >= 0 ? { redo: b.redo as number } : {}),
    ...(code ? { code } : {}),
  };
}

/** /api/runs and below. False: not one of them. */
export async function handleRuns(
  method: string,
  p: string,
  body: any,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b));
  };
  const rest = p.slice("/api/runs".length).split("/").filter(Boolean).map(decodeURIComponent);
  if (method === "GET" && !rest.length) {
    json(200, runStates());
    return true;
  }
  if (method === "POST" && !rest.length) {
    const turn = turnOf(body);
    if (typeof turn === "string") {
      json(400, { error: turn });
      return true;
    }
    try {
      json(200, { chatId: await startRun(turn) });
    } catch (e) {
      json(e instanceof Busy ? 409 : 400, { error: (e as Error).message });
    }
    return true;
  }
  if (method === "GET" && rest.length === 1 && rest[0] === "watch") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    // (First what's going on now, so a page that just opened has its dots.)
    for (const s of states.values()) if (s.state !== "idle") res.write(`data: ${JSON.stringify(s)}\n\n`);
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
  if (method === "GET" && rest.length === 2 && rest[1] === "events") {
    watchRun(rest[0], req, res);
    return true;
  }
  if (method === "POST" && rest.length === 2 && rest[1] === "stop") {
    json(200, { ok: stopRun(rest[0]) });
    return true;
  }
  // What the person sends while the chat works: queued, taken back, changed, or sent now.
  if (rest[1] === "queue" && rest.length >= 2 && rest.length <= 4) {
    const run = live.get(rest[0]);
    if (method === "PATCH" && body == null)
      body = await new Promise((done) => {
        let s = "";
        req.on("data", (c) => {
          s += c;
        });
        req.on("end", () => {
          try {
            done(JSON.parse(s));
          } catch {
            done({});
          }
        });
        req.on("error", () => done({}));
      });
    if (method === "POST" && rest.length === 2) {
      const turn = turnOf({ ...body, chatId: rest[0] });
      if (typeof turn === "string") {
        json(400, { error: turn });
        return true;
      }
      const q: Queued = {
        id: crypto.randomUUID(),
        text: turn.text,
        ...(turn.images.length ? { images: turn.images } : {}),
        at: Date.now(),
      };
      if (run) {
        run.inbox.add(q);
        json(200, q);
        return true;
      }
      // Nothing running (any more): it's simply the next turn, when the request says with which model.
      if (!turn.model) {
        json(409, { error: "This chat isn't working any more: send it as a message." });
        return true;
      }
      try {
        await startRun(turn);
        json(200, { ...q, started: true });
      } catch (e) {
        json(e instanceof Busy ? 409 : 400, { error: (e as Error).message });
      }
      return true;
    }
    const late = () => json(409, { error: "It was picked up already." });
    if (!run) {
      late();
      return true;
    }
    if (method === "DELETE" && rest.length === 3) {
      if (await run.inbox.remove(rest[2])) json(200, { ok: true });
      else late();
      return true;
    }
    if (method === "PATCH" && rest.length === 3) {
      const text = String(body?.text || "").slice(0, 200000);
      if (!text.trim()) {
        json(400, { error: "Nothing to send" });
        return true;
      }
      const q = await run.inbox.edit(rest[2], text);
      if (q) json(200, q);
      else late();
      return true;
    }
    if (method === "POST" && rest.length === 4 && rest[3] === "now") {
      const q = run.inbox.queue.find((x) => x.id === rest[2]);
      if (!q) {
        late();
        return true;
      }
      // The harness can be interrupted and goes on with what waits; any other turn is ended and a new one started with it.
      if (run.inbox.interrupt) run.inbox.interrupt();
      else {
        run.then = q;
        run.cancel.abort(new Error("Cancelled"));
      }
      json(200, { ok: true });
      return true;
    }
  }
  return false;
}
