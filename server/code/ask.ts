// A quick question about code, asked in the editor's text (the page's side is src/code/ext/inlineAsk.tsx): the picked
// model answers it briefly, from the code it's about and some of the file around it, and the answer streams back. It
// is a short conversation that isn't kept; "Continue in a chat" makes it a chat (of the project the folder is, when
// it's one), with the code as its first message's context.
//
//   POST /api/code/x/ask {model, path, root?, rel?, language, lines, kind, name?, code, before, beforeFrom, after,
//        afterFrom, turns: [{q, a}], question}                → {id}: the answer is being written
//   GET  /api/code/x/ask/<id>?at=<n>   → {text, at, done, thinking?, error?}: what was written after the first n
//        characters (it waits up to 12 seconds for more); `error` says in plain words why it stopped
//   POST /api/code/x/ask/<id>/stop     → {ok}: stops it (the box was closed, or Stop pressed)
//   POST /api/code/x/ask/chat {model, path, root?, rel?, language, lines, kind, name?, code, turns: [{q, a, model}]}
//        → {chatId, project?}: the chat that was made
//
// An answer nobody asks after for a while (the page went away) is stopped. A file kept from the model (the project's
// patterns) is refused, as suggestions refuse it (./complete.ts).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HIDE, type Project } from "../../shared/projects";
import type { ChatMessage, ModelMessage } from "../../shared/types";
import { askModel, findModel } from "../ai";
import { newProjectChat } from "../projects";
import { DATA, newChat, readChat, writeChat } from "../store";
import { hidden } from "./scope";

type Reply = (status: number, body: unknown) => void;
class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** How long an answer may take, how long one is kept after it ends, and how long it goes on with nobody asking. */
const PATIENCE = 180_000,
  KEEP = 120_000,
  UNWATCHED = 45_000;
/** What's taken of what the page sends, at most (characters). */
const MAX = { code: 16_000, before: 6_000, after: 3_000, q: 4_000, a: 12_000, turns: 12 };

// ---- Files kept from the model (as ./complete.ts checks them) ----
const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
let projects: { at: number; list: Project[] } | null = null;
function allProjects(): Project[] {
  if (projects && Date.now() - projects.at < 5000) return projects.list;
  const dir = path.join(DATA, "projects"),
    list: Project[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    /* no projects yet */
  }
  for (const n of names)
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"));
      if (p && typeof p.folder === "string") list.push(p);
    } catch {
      /* a broken one: skipped */
    }
  projects = { at: Date.now(), list };
  return list;
}
/** Whether a file of a folder is kept from the model by the project the folder belongs to. */
export function keptAway(rootRaw: unknown, relRaw: unknown): boolean {
  if (typeof rootRaw !== "string" || typeof relRaw !== "string" || !rootRaw || !relRaw || relRaw.includes("\0"))
    return false;
  const root = path.resolve(rootRaw),
    same = (a: string) => fold(path.resolve(a)) === fold(root);
  const inTrees = fold(root).startsWith(fold(path.join(DATA, "worktrees") + path.sep));
  const hide = new Set<string>();
  for (const p of allProjects())
    if (inTrees || same(p.folder) || (p.folders || []).some((f) => same(f.path)))
      for (const h of p.hide ?? DEFAULT_HIDE) hide.add(h);
  if (!hide.size) return false;
  return hidden({ folder: root, extras: [], hide: [...hide], roots: [root] }, path.join(root, relRaw));
}
/** The project a folder is (its main folder or one of its others), when it's one. */
function projectOf(rootRaw: unknown): Project | null {
  if (typeof rootRaw !== "string" || !rootRaw || !path.isAbsolute(rootRaw)) return null;
  const root = fold(path.resolve(rootRaw)),
    same = (a: string) => fold(path.resolve(a)) === root;
  projects = null;
  return allProjects().find((p) => same(p.folder) || (p.folders || []).some((f) => same(f.path))) || null;
}

// ---- What the model is told ----
const SYSTEM = `You answer quick questions about code, inline in the user's code editor, right under the code they asked about. Be brief and to the point: a few sentences or a short list. No preamble, don't repeat the question, no summary at the end. Use Markdown, and fenced code blocks with the language for code. When the user asks you to change, fix or rewrite the code they asked about, give the complete new version of exactly that code in one fenced block, with its indentation as in the file and nothing left out, so it can replace that code as it is; then at most two sentences on what changed. Don't rewrite the code when the question doesn't ask for a change.`;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").slice(0, max) : "");
const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.floor(Number(v)) : 1);
/** A fence that the text in it can't end early. */
const fence = (s: string) => {
  let f = "```";
  while (s.includes(f)) f += "`";
  return f;
};
const block = (lang: string, s: string) => {
  const f = fence(s);
  return `${f}${lang}\n${s}\n${f}`;
};
const linesOf = (from: number, to: number) => (from === to ? `line ${from}` : `lines ${from}–${to}`);

interface About {
  path: string;
  root?: string;
  rel?: string;
  language: string;
  from: number;
  to: number;
  kind: string;
  name: string;
  code: string;
}
function aboutOf(b: any): About {
  if (typeof b?.path !== "string" || !b.path || typeof b?.code !== "string")
    throw new Bad(400, "A question needs the code it's about and its file's name.");
  const from = num(b.lines?.from),
    to = Math.max(from, num(b.lines?.to));
  return {
    path: b.path.slice(0, 400),
    root: typeof b.root === "string" ? b.root : undefined,
    rel: typeof b.rel === "string" ? b.rel : undefined,
    language: str(b.language, 40).replace(/[^\w+#.-]/g, ""),
    from,
    to,
    kind: b.kind === "function" || b.kind === "line" ? b.kind : "selection",
    name: str(b.name, 80).replace(/\s+/g, " "),
    code: str(b.code, MAX.code),
  };
}

/** The first message: the file, the code the questions are about, the file around it, then the first question. */
function contextOf(a: About, b: any, question: string): string {
  const lang = a.language.toLowerCase(),
    where = linesOf(a.from, a.to);
  const what =
    a.kind === "function"
      ? `the function ${a.name ? `${a.name} ` : ""}(${where})`
      : a.kind === "line"
        ? where
        : `the code I selected (${where})`;
  const before = str(b.before, MAX.before * 2).slice(-MAX.before),
    after = str(b.after, MAX.after * 2).slice(0, MAX.after);
  const beforeFrom = num(b.beforeFrom),
    afterFrom = num(b.afterFrom);
  return [
    `I'm looking at ${a.rel || a.path}${a.language ? ` (${a.language})` : ""}. My question is about ${what}:`,
    block(lang, a.code),
    before.trim() ? `For context, the file before it (lines ${beforeFrom}–${a.from - 1}):\n${block(lang, before)}` : "",
    after.trim()
      ? `And after it (lines ${afterFrom}–${afterFrom + after.split("\n").length - 1}):\n${block(lang, after)}`
      : "",
    `My question: ${question}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
function messagesOf(a: About, b: any): ModelMessage[] {
  const question = str(b?.question, MAX.q).trim();
  if (!question) throw new Bad(400, "Type a question first.");
  const turns: { q: string; a: string }[] = (Array.isArray(b?.turns) ? b.turns : [])
    .slice(-MAX.turns)
    .map((t: any) => ({ q: str(t?.q, MAX.q).trim(), a: str(t?.a, MAX.a).trim() }))
    .filter((t: { q: string; a: string }) => t.q && t.a);
  const out: ModelMessage[] = [{ role: "system", content: SYSTEM }];
  // (The code goes with the first question, as it is now: it may have changed since, by an answer put in.)
  turns.forEach((t, i) => {
    out.push({ role: "user", content: i === 0 ? contextOf(a, b, t.q) : t.q }, { role: "assistant", content: t.a });
  });
  out.push({ role: "user", content: turns.length ? question : contextOf(a, b, question) });
  return out;
}

// ---- Answers being written ----
interface Job {
  text: string;
  done: boolean;
  error: string;
  thinking: boolean;
  ctrl: AbortController;
  seen: number;
  ended: number;
  wake: Set<() => void>;
}
const jobs = new Map<string, Job>();
const wake = (j: Job) => {
  for (const f of [...j.wake]) f();
};
setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (j.done && now - j.ended > KEEP) jobs.delete(id);
    else if (!j.done && now - j.seen > UNWATCHED) j.ctrl.abort();
  }
}, 10_000).unref();

function why(e: unknown, found: NonNullable<ReturnType<typeof findModel>>): string {
  const msg = String((e as Error)?.message || e),
    name = found.provider.name;
  if ((e as Error)?.name === "TimeoutError" || /timed? ?out/i.test(msg))
    return `${found.model} took longer than ${PATIENCE / 60_000} minutes. Ask again, or pick a quicker model.`;
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET/i.test(msg))
    return found.provider.place === "network"
      ? `${name} isn't answering: is that computer on?`
      : `${name} doesn't answer${found.provider.local ? ": start it, or pick another model" : ""}.`;
  return `${name} gave no answer: ${msg.slice(0, 300)}`;
}

function start(b: any): { id: string } {
  const id0 = typeof b?.model === "string" ? b.model : "";
  if (!id0) throw new Bad(400, "Pick a model first: the menu beside Send.");
  const found = findModel(id0);
  if (!found)
    throw new Bad(
      400,
      `The model picked here (${id0.slice(id0.indexOf("::") + 2)}) isn't there any more. Pick another one.`,
    );
  const about = aboutOf(b);
  if (keptAway(about.root, about.rel))
    throw new Bad(403, "This file is kept from the model (the project's settings), so nothing of it is sent.");
  const messages = messagesOf(about, b);
  const id = crypto.randomUUID(),
    ctrl = new AbortController(),
    timeout = AbortSignal.timeout(PATIENCE);
  const j: Job = {
    text: "",
    done: false,
    error: "",
    thinking: false,
    ctrl,
    seen: Date.now(),
    ended: 0,
    wake: new Set(),
  };
  jobs.set(id, j);
  void (async () => {
    try {
      await askModel({
        ...found,
        messages,
        tools: [],
        signal: AbortSignal.any([ctrl.signal, timeout]),
        onText: (d) => {
          j.text += d;
          wake(j);
        },
        onThinking: () => {
          if (!j.thinking) {
            j.thinking = true;
            wake(j);
          }
        },
      });
      if (!j.text.trim()) j.error = `${found.model} gave an empty answer. Ask again, or pick another model.`;
    } catch (e) {
      if (!ctrl.signal.aborted)
        j.error = why(timeout.aborted ? Object.assign(new Error("timed out"), { name: "TimeoutError" }) : e, found);
    } finally {
      j.done = true;
      j.ended = Date.now();
      wake(j);
    }
  })();
  return { id };
}

async function poll(id: string, at: number) {
  const j = jobs.get(id);
  if (!j) throw new Bad(404, "That answer isn't there any more (the server may have started again). Ask once more.");
  j.seen = Date.now();
  if (j.text.length <= at && !j.done) {
    await new Promise<void>((ok) => {
      const done = () => {
        clearTimeout(t);
        j.wake.delete(done);
        ok();
      };
      const t = setTimeout(done, 12_000);
      j.wake.add(done);
    });
  }
  j.seen = Date.now();
  return {
    text: j.text.slice(at),
    at: j.text.length,
    done: j.done,
    ...(j.thinking && !j.text ? { thinking: true } : {}),
    ...(j.error ? { error: j.error } : {}),
  };
}

// ---- Continue in a chat ----
async function makeChat(b: any): Promise<{ chatId: string; project?: string }> {
  const about = aboutOf(b);
  if (keptAway(about.root, about.rel))
    throw new Bad(403, "This file is kept from the model (the project's settings), so nothing of it goes into a chat.");
  const turns: { q: string; a: string; model: string }[] = (Array.isArray(b?.turns) ? b.turns : [])
    .slice(0, 30)
    .map((t: any) => ({ q: str(t?.q, MAX.q).trim(), a: str(t?.a, MAX.a * 2).trim(), model: str(t?.model, 300) }))
    .filter((t: { q: string; a: string }) => t.q && t.a);
  if (!turns.length) throw new Bad(400, "Ask something first: a chat is made of the questions and their answers.");
  const project = projectOf(about.root);
  const title = turns[0].q.replace(/\s+/g, " ").trim().slice(0, 70);
  let chat;
  if (project) {
    const id = await newProjectChat(project.id, { title });
    chat = readChat(id);
    if (!chat) throw new Bad(500, "The chat was made, but it couldn't be read back.");
  } else {
    chat = newChat();
    chat.title = title;
  }
  // The code is the first message's context, as a text file sent with it (the chat shows it as a chip to open).
  const name =
    `${about.rel || about.path}, ${linesOf(about.from, about.to)}${about.kind === "function" && about.name ? ` (${about.name})` : ""}`.replace(
      /[\]\n]/g,
      " ",
    );
  const file = `\n\n[File: ${name}]\n\`\`\`\n${about.code.replace(/```/g, "'''")}\n\`\`\``;
  const now = Date.now(),
    messages: ChatMessage[] = [],
    history: ModelMessage[] = [];
  turns.forEach((t, i) => {
    const q = i === 0 ? `${t.q}${file}` : t.q,
      at = now - (turns.length - i) * 2;
    messages.push(
      { role: "user", text: q, at },
      { role: "assistant", parts: [{ type: "text", text: t.a }], ...(t.model ? { model: t.model } : {}), at: at + 1 },
    );
    history.push({ role: "user", content: q }, { role: "assistant", content: t.a });
  });
  chat.messages = messages;
  chat.history = history;
  chat.updatedAt = now;
  writeChat(chat);
  return { chatId: chat.id, ...(project ? { project: project.id } : {}) };
}

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "POST") {
      reply(200, start(body));
      return true;
    }
    if (rest === "/chat" && method === "POST") {
      reply(200, await makeChat(body));
      return true;
    }
    const m = /^\/([\w-]{8,64})(\/stop)?$/.exec(rest);
    if (m && !m[2] && method === "GET") {
      reply(200, await poll(m[1], Math.max(0, Math.floor(Number(query.get("at")) || 0))));
      return true;
    }
    if (m && m[2] && method === "POST") {
      jobs.get(m[1])?.ctrl.abort();
      reply(200, { ok: true });
      return true;
    }
  } catch (e) {
    reply(e instanceof Bad ? e.status : (e as { status?: number }).status || 500, { error: (e as Error).message });
    return true;
  }
  return false;
}
