// Suggestions from a model as you type (the page's side is src/code/ext/inlineAi.ts): the text before and after the
// cursor goes to one of Archmarshal's models, and what belongs at the cursor comes back. Off until the person
// switches it on (Settings → Code editor); what they chose is kept in data/code/suggest.json.
//
//   GET  /api/code/x/complete                 → {settings}
//   PUT  /api/code/x/complete {on?, model?, delay?, size?}   → {settings}
//   POST /api/code/x/complete {id, path, language, before, after, root?, rel?}  → {text} ("" when nothing fits,
//        with `cancelled` when it was stopped); an error says in plain words why no suggestion came
//   POST /api/code/x/complete/cancel {id}     → {ok}: the request with that id is dropped (typing went on)
//
// Ollama is asked to fill in the middle (/api/generate with a suffix), which models made for it do well and fast. A
// model that can't (Ollama says so), and every other kind of server, gets a chat prompt that asks for nothing but
// the text to insert. A suggestion never starts Strata's model (it's only asked while it serves the one picked);
// Ollama loads the picked model if it isn't loaded yet, with the chats' own context size, so a model the chats
// loaded isn't loaded again with another.
//
// A file kept from the model (the project's patterns) is never sent by the page; this looks again where it can tell
// which project a folder belongs to, and refuses.
import fs from "node:fs";
import path from "node:path";
import { roomFor } from "../local";
import { strataReady } from "../strata";
import { DEFAULT_HIDE, type Project } from "../../shared/projects";
import type { Provider } from "../../shared/types";
import { askModel, findModel } from "../ai";
import { DATA, readSettings } from "../store";
import { countGemini } from "../usage";
import { hidden } from "./scope";

type Reply = (status: number, body: unknown) => void;
type Size = "line" | "lines" | "block";
interface Suggest {
  on: boolean;
  model: string;
  /** How long after the last key a suggestion is asked for (ms). */ delay: number;
  size: Size;
  /** A suggestion may start (or load) the model when it isn't running; else none comes until it is. */ wake: boolean;
}

const FILE = path.join(DATA, "code", "suggest.json");
const DEFAULTS: Suggest = { on: false, model: "", delay: 400, size: "lines", wake: false };
const SIZES: Record<Size, { tokens: number; lines: number; words: string }> = {
  line: { tokens: 64, lines: 1, words: "Finish the line being written: one line at most." },
  lines: {
    tokens: 160,
    lines: 6,
    words: "Finish the statement or the small block being written: a few lines at most.",
  },
  block: {
    tokens: 420,
    lines: 24,
    words: "Finish the function or the block being written: about twenty lines at most.",
  },
};
/** How much of the file goes along (characters before and after the cursor), and how long an answer may take. */
const BEFORE = 8000,
  AFTER = 2000,
  PATIENCE = 25_000;
const MARK = "<CURSOR>";

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function clean(s: any): Suggest {
  const delay = Number(s?.delay);
  return {
    on: s?.on === true,
    model: typeof s?.model === "string" && s.model.length <= 300 ? s.model : "",
    delay: Number.isFinite(delay) ? Math.min(3000, Math.max(100, Math.round(delay))) : DEFAULTS.delay,
    size: s?.size === "line" || s?.size === "lines" || s?.size === "block" ? s.size : DEFAULTS.size,
    wake: s?.wake === true,
  };
}
let kept: Suggest | null = null;
function read(): Suggest {
  if (kept) return kept;
  try {
    kept = clean(JSON.parse(fs.readFileSync(FILE, "utf8")));
  } catch {
    kept = { ...DEFAULTS };
  }
  return kept;
}
function write(patch: any): Suggest {
  const next = clean({ ...read(), ...(patch && typeof patch === "object" ? patch : {}) });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
  return (kept = next);
}

// ---- Files kept from the model ----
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
/** Whether a file of a folder is kept from the model by the project the folder belongs to. A chat's own copy of a
 *  project (under data/worktrees) isn't told apart here: every project's patterns hold there. */
function keptAway(rootRaw: unknown, relRaw: unknown): boolean {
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

// ---- Asking ----
const auth = (p: Provider): Record<string, string> => (p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {});
async function failed(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  try {
    const j = JSON.parse(body);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    return String(typeof e === "string" ? e : e?.message || body).slice(0, 300);
  } catch {
    return body.slice(0, 300) || `${res.status} ${res.statusText}`;
  }
}
const post = (url: string, p: Provider, body: object, signal: AbortSignal) =>
  fetch(url, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", ...auth(p) },
    body: JSON.stringify(body),
  });

interface Job {
  provider: Provider;
  model: string;
  name: string;
  language: string;
  before: string;
  after: string;
  size: Size;
  wake: boolean;
  signal: AbortSignal;
}

function chatMessages(j: Job) {
  const system = `You are the code completion of an editor. The user sends a file with the marker ${MARK} where the cursor is. Answer with exactly the text that belongs at the marker, and nothing else: no explanation, no markdown fences, and nothing that already stands before or after the marker. ${SIZES[j.size].words} Keep the file's indentation and style. If nothing belongs there, answer with an empty message.`;
  return [
    { role: "system" as const, content: system },
    {
      role: "user" as const,
      content: `File: ${j.name}${j.language ? ` (${j.language})` : ""}\n\n${j.before}${MARK}${j.after}`,
    },
  ];
}

/** Which Ollama models can't fill in the middle, or can't have their thinking switched off (found by asking once). */
const noInsert = new Set<string>(),
  noThinkSwitch = new Set<string>();
async function ollama(j: Job): Promise<string> {
  // (A suggestion comes by itself while typing: it never puts another model out.)
  await roomFor(j.provider, j.model, true);
  const p = j.provider,
    options = { num_predict: SIZES[j.size].tokens, temperature: 0.1, num_ctx: readSettings().ai.numCtx };
  if (!j.wake) {
    // (Asking Ollama for a model that isn't loaded loads it, which takes a while and the graphics card's memory: a
    // suggestion only does that when the person said it may.)
    const loaded: string[] = await fetch(`${p.baseUrl}/api/ps`, {
      headers: auth(p),
      signal: AbortSignal.any([j.signal, AbortSignal.timeout(1500)]),
    })
      .then((r) => r.json())
      .then(
        (d) =>
          (Array.isArray(d?.models) ? d.models : []).flatMap((m: any) => [
            String(m?.name || "").toLowerCase(),
            String(m?.model || "").toLowerCase(),
          ]),
        () => [],
      );
    const want = j.model.toLowerCase();
    if (!loaded.includes(want) && !loaded.includes(`${want}:latest`))
      throw new Bad(
        409,
        `Ollama doesn't have ${j.model} loaded right now, and a suggestion doesn't load a model. Use it in a chat first, or allow it under Settings → Code editor ("Start the model when it isn't running").`,
      );
  }
  if (!noInsert.has(j.model)) {
    // (An empty suffix would make it an ordinary prompt, answered in sentences: there's always one.)
    const res = await post(
      `${p.baseUrl}/api/generate`,
      p,
      { model: j.model, prompt: j.before, suffix: j.after || "\n", stream: false, options },
      j.signal,
    );
    if (res.ok) return String((await res.json())?.response || "");
    const why = await failed(res);
    if (!/does not support (insert|generate)|suffix/i.test(why)) throw new Error(why);
    noInsert.add(j.model);
  }
  for (;;) {
    const think = noThinkSwitch.has(j.model) ? {} : { think: false };
    const res = await post(
      `${p.baseUrl}/api/chat`,
      p,
      { model: j.model, messages: chatMessages(j), stream: false, ...think, options },
      j.signal,
    );
    if (res.ok) return String((await res.json())?.message?.content || "");
    const why = await failed(res);
    if ("think" in think && /think/i.test(why)) {
      noThinkSwitch.add(j.model);
      continue;
    }
    throw new Error(why);
  }
}

/** Models that want their answer's length under OpenAI's newer name (and no temperature). */
const newStyle = new Set<string>();
async function openAi(j: Job): Promise<string> {
  const p = j.provider;
  if (p.id === "strata") {
    // (Strata serves one model at a time, and starting one takes a while and ends what the other is doing.)
    const served: string[] = await fetch(`${p.baseUrl}/models`, {
      headers: auth(p),
      signal: AbortSignal.any([j.signal, AbortSignal.timeout(1500)]),
    })
      .then((r) => r.json())
      .then(
        (d) => (Array.isArray(d?.data) ? d.data : []).map((m: any) => String(m?.id || "").toLowerCase()),
        () => [],
      );
    if (!served.includes(j.model.toLowerCase())) {
      if (!j.wake)
        throw new Bad(
          409,
          `Strata isn't running ${j.model} right now, and a suggestion doesn't start a model. Start it from a chat, or allow it under Settings → Code editor ("Start the model when it isn't running").`,
        );
      // (Starting takes longer than a suggestion waits: the model goes on starting, and the next one is answered.)
      await roomFor(p, j.model, true);
      try {
        await strataReady(j.model, j.signal);
      } catch (e) {
        throw j.signal.aborted ? new Bad(409, `Strata is starting ${j.model}: suggestions come once it's running.`) : e;
      }
    }
  }
  for (;;) {
    const room = newStyle.has(`${p.id}::${j.model}`)
      ? { max_completion_tokens: SIZES[j.size].tokens }
      : { max_tokens: SIZES[j.size].tokens, temperature: 0.1 };
    // (Local servers are llama.cpp's kind: this keeps a thinking model from using the room up before it answers.)
    const res = await post(
      `${p.baseUrl}/chat/completions`,
      p,
      {
        model: j.model,
        messages: chatMessages(j),
        stream: false,
        ...room,
        ...(p.place !== "online" ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      },
      j.signal,
    );
    if (p.cloud === "gemini" && res.ok) countGemini(j.model);
    if (res.ok) {
      const d: any = await res.json(),
        c = d?.choices?.[0];
      const text = typeof c?.message?.content === "string" ? c.message.content : "";
      if (!text.trim() && c?.finish_reason === "length")
        throw new Error(
          `${j.model} thought until its room was used up and never answered. Pick a model that answers straight away for suggestions.`,
        );
      return text;
    }
    const why = await failed(res);
    if ("max_tokens" in room && /max_completion_tokens|temperature/i.test(why)) {
      newStyle.add(`${p.id}::${j.model}`);
      continue;
    }
    throw new Error(why);
  }
}

async function claude(j: Job): Promise<string> {
  const a = await askModel({
    provider: j.provider,
    model: j.model,
    messages: chatMessages(j),
    tools: [],
    signal: j.signal,
    onText: () => {},
    onThinking: () => {},
  });
  return a.text;
}

/** What a model answered, as what goes in at the cursor: without the wrapping and the repeats models add, and no
 *  longer than was asked for. */
function tidy(raw: string, j: Job): string {
  let t = raw
    .replace(/\r\n?/g, "\n")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/^[\s\S]*<\/think>/, "");
  const fence = /```[^\n]*\n([\s\S]*?)(?:\n```|$)/.exec(t);
  if (fence) t = fence[1];
  t = t.split(MARK).join("");
  // The start of the line the cursor is in, said again.
  const lineStart = j.before.slice(j.before.lastIndexOf("\n") + 1);
  if (lineStart.trim().length >= 2) {
    if (t.startsWith(lineStart)) t = t.slice(lineStart.length);
    else if (t.startsWith(lineStart.trimStart()) && lineStart.trimStart().length >= 3)
      t = t.slice(lineStart.trimStart().length);
  }
  // What stands after the cursor, said again at the end: the rest of the line, or the lines that follow.
  const lineRest = j.after.split("\n")[0].trimEnd();
  for (let k = Math.min(t.length, j.after.length, 600); k >= 8; k--)
    if (t.endsWith(j.after.slice(0, k)) && j.after.slice(0, k).trim().length >= 8) {
      t = t.slice(0, -k);
      break;
    }
  if (lineRest && t.trimEnd().endsWith(lineRest)) {
    const cut = t.trimEnd().slice(0, -lineRest.length);
    // (A closing bracket of its own, as in "bar()" before a ")", stays: only one too many is the line's.)
    const count = (s: string, re: RegExp) => (s.match(re) || []).length;
    if (lineRest.length >= 2 || count(t, /[)\]}]/g) > count(t, /[([{]/g) || !/[)\]}]/.test(lineRest)) t = cut;
  }
  // At the end of a line: a last line that is the very line that follows (the bracket that closes the block,
  // which the editor put there already).
  if (!lineRest && t.includes("\n")) {
    const next = j.after
        .split("\n")
        .slice(1)
        .find((l) => l.trim()),
      last = t.trimEnd().split("\n").pop()!;
    if (next !== undefined && last.trimEnd() === next.trimEnd()) t = t.trimEnd().slice(0, -last.length);
  }
  const lines = t.split("\n"),
    most = SIZES[j.size].lines;
  // (At the end of a line the suggestion may be the lines that follow: the line break in front doesn't count.)
  const lead = lines.findIndex((l) => l.trim());
  if (lead < 0) return "";
  t = lines
    .slice(0, lead + most)
    .join("\n")
    .trimEnd();
  return t.length > 6000 ? t.slice(0, 6000) : t;
}

const running = new Map<string, AbortController>();

async function suggest(b: any): Promise<{ text: string; cancelled?: boolean }> {
  const s = read();
  const id = typeof b?.id === "string" && b.id.length <= 80 ? b.id : "";
  if (typeof b?.before !== "string" || typeof b?.after !== "string" || typeof b?.path !== "string")
    throw new Bad(400, "A suggestion needs the file's name and the text around the cursor.");
  if (!s.model) throw new Bad(400, "No model is picked for suggestions yet. Pick one under Settings → Code editor.");
  if (keptAway(b.root, b.rel))
    throw new Bad(403, "This file is kept from the model (the project's settings), so nothing of it is sent.");
  const found = findModel(s.model);
  if (!found)
    throw new Bad(
      400,
      `The model picked for suggestions (${s.model.slice(s.model.indexOf("::") + 2)}) isn't there any more. Pick another under Settings → Code editor.`,
    );
  // Whole lines at the far ends, so the model doesn't start in the middle of a word.
  let before = b.before.replace(/\r\n?/g, "\n"),
    after = b.after.replace(/\r\n?/g, "\n");
  if (before.length > BEFORE) {
    before = before.slice(-BEFORE);
    before = before.slice(before.indexOf("\n") + 1);
  }
  if (after.length > AFTER) {
    after = after.slice(0, AFTER);
    const nl = after.lastIndexOf("\n");
    if (nl > 0) after = after.slice(0, nl);
  }
  const ctrl = new AbortController();
  if (id) {
    running.get(id)?.abort();
    running.set(id, ctrl);
  }
  const job: Job = {
    ...found,
    name: b.path.slice(-300),
    language: typeof b.language === "string" ? b.language.slice(0, 60) : "",
    before,
    after,
    size: s.size,
    wake: s.wake,
    signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(PATIENCE)]),
  };
  try {
    const raw = await (found.provider.kind === "ollama"
      ? ollama(job)
      : found.provider.kind === "claude"
        ? claude(job)
        : openAi(job));
    return { text: tidy(raw, job) };
  } catch (e) {
    if (ctrl.signal.aborted) return { text: "", cancelled: true };
    if (e instanceof Bad) throw e;
    const msg = String((e as Error)?.message || e),
      name = found.provider.name;
    if ((e as Error)?.name === "TimeoutError" || /timed? ?out/i.test(msg))
      throw new Bad(
        504,
        `${found.model} took longer than ${PATIENCE / 1000} seconds. A smaller model suits suggestions better.`,
      );
    if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(msg))
      throw new Bad(
        502,
        found.provider.place === "network"
          ? `${name} isn't answering: is that computer on?`
          : `${name} doesn't answer${found.provider.local ? `: start it, or pick another model under Settings → Code editor` : ""}.`,
      );
    throw new Bad(502, `${name} gave no suggestion: ${msg}`);
  } finally {
    if (id && running.get(id) === ctrl) running.delete(id);
  }
}

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "GET") {
      reply(200, { settings: read() });
      return true;
    }
    if (rest === "" && method === "PUT") {
      reply(200, { settings: write(body) });
      return true;
    }
    if (rest === "" && method === "POST") {
      reply(200, await suggest(body));
      return true;
    }
    if (rest === "/cancel" && method === "POST") {
      if (typeof body?.id === "string") running.get(body.id)?.abort();
      reply(200, { ok: true });
      return true;
    }
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
    return true;
  }
  return false;
}
