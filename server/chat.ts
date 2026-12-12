// One turn of the chat: the model answers, calling the apps' tools as it needs them, and everything streams to the
// page as it happens. The chat is saved after every step, so a turn that's cancelled keeps what it had.
import fs from "node:fs";
import path from "node:path";
import type { CodeAllow } from "../shared/code";
import type { FromChat } from "../shared/projects";
import type { ActionRef, ActionResult, Chat, ChatEvent, ChatMessage, ContextUse, Focus, ModelMessage, Part, Picture, Provider } from "../shared/types";
import { askModel, findModel, NoToolsError, type ToolDef } from "./ai";
import type { LiveApp, LiveTool, RunContext } from "./apps/app";
import { liveApps } from "./apps/registry";
import { runCode } from "./code/harness";
import { runResearch } from "./research";
import { talkApp, talkSystem, type TalkTurn } from "./talk";
import type { Inbox } from "./runs";
import { allChats, newChat, readChat, readSettings, writeChat } from "./store";

const MAX_ROUNDS = 6;

function systemPrompt(apps: LiveApp[]) {
  const s = readSettings();
  return [
    `You are ${s.theme.brand}, a personal assistant that runs on the user's own computer and works with their apps. Today is ${new Date().toISOString().slice(0, 10)}.`,
    apps.length
      ? `You can use tools from these apps:\n${apps.map((a) => `- ${a.name}: ${a.guide || a.description}`).join("\n")}\nUse a tool when the request is about an app's data or needs it to do something; answer directly otherwise. A tool's result is often shown to the user as a card: then don't repeat its contents, add a short comment and what they can do next. Never invent what a tool would have returned.`
      : "No app tools are available in this conversation: answer from what you know, and say so when something would need an app.",
    "Be brief and plain. Use Markdown where it helps.",
    // How code is shown: a block is drawn with its language and line numbers; a long one, or one with a file name,
    // opens beside the chat, where an HTML page can be previewed and files that link to each other work together.
    "Code goes in fenced blocks with the language. When a block is a whole file, put the file's name after the language on the fence line (```html index.html), and write the complete file, not an excerpt. For something made of several files (a website with several pages, a page with its stylesheet and script), write one block per file and link them by their relative names (href=\"menu.html\", href=\"style.css\"): the user can open each beside the chat and click through the pages in a preview. Make one file when that's all the request needs.",
    // Changing a file written earlier in the chat: an edit block, which the page applies to the file (and to its preview).
    "To change a file you wrote earlier in this chat, don't write it all again: write an edit block. Its fence line is ```edit and the file's name, and it holds one or more sections, each exactly:\n<<<<<<< SEARCH\n(a few lines exactly as they are in the file now, enough to be found only once)\n=======\n(the lines to put in their place)\n>>>>>>> REPLACE\nThe change shows in the user's preview at once. Copy the SEARCH lines character for character from the file's latest state. Write the whole file again (a normal block with its name) only when most of it changes.",
    s.ai.instructions,
  ].filter(Boolean).join("\n\n");
}

// ---- Long chats ----
// The whole conversation goes to the model on every turn, so a long one outgrows what the model can read (a local
// model then silently drops the start). Before that happens the older messages are summarized by the model itself and
// only the summary is sent from then on; the last couple of exchanges stay as they are. The page keeps every message.

const tokens = (m: ModelMessage) => Math.ceil((m.content.length + (m.toolCalls ? JSON.stringify(m.toolCalls).length : 0)) / 3) + (m.images?.length || 0) * 1600;
/** Room kept for the instructions, the tools' descriptions and the answer. */
const RESERVED = 5000;

export function contextUse(chat: Chat, provider: Provider): ContextUse {
  // What fills it: the summary of what came before, then the messages since, by who wrote them.
  const n = { summary: Math.ceil((chat.summary || "").length / 3), yours: 0, answers: 0, tools: 0, pictures: 0 };
  const byTool = new Map<string, number>();
  for (const m of chat.history.slice(chat.summarized || 0)) {
    const pictures = (m.images?.length || 0) * 1600, text = tokens(m) - pictures;
    n.pictures += pictures;
    if (m.role === "tool") { n.tools += text; byTool.set(m.toolName || "a tool", (byTool.get(m.toolName || "a tool") || 0) + text); }
    else if (m.role === "user") n.yours += text; else n.answers += text;
  }
  const of = [...byTool].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => b.tokens - a.tokens).slice(0, 8);
  const parts = ([["Summary of the earlier messages", n.summary], ["Your messages", n.yours], ["Answers", n.answers], ["What your apps' tools returned", n.tools], ["Pictures", n.pictures]] as [string, number][])
    .filter(([, t]) => t > 0).map(([name, t]) => ({ name, tokens: t, ...(name.startsWith("What your apps") && of.length > 1 ? { of } : {}) }));
  // Ollama reads as much as Settings gives it; the services read far more, but long prompts cost money and time.
  const window = provider.kind === "ollama" ? Math.max(2000 + RESERVED, readSettings().ai.numCtx) : 0;
  return { used: parts.reduce((sum, p) => sum + p.tokens, 0), budget: window ? window - RESERVED : 60_000, parts, ...(window ? { window } : {}) };
}

/** Summarizes the history up to the `keep`-th last message of theirs (never in the middle of a tool call and its
 *  result); false when there's nothing older than that. */
export async function compactChat(chat: Chat, found: { provider: Provider; model: string }, signal: AbortSignal, keep = 2): Promise<boolean> {
  const from = chat.summarized || 0;
  const theirs = chat.history.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= from);
  const cut = theirs.at(-keep) ?? -1;
  if (cut <= from) return false;
  const said = chat.history.slice(from, cut).map((m) =>
    m.role === "user" ? `User: ${m.content}${m.images?.length ? ` [with ${m.images.length} picture${m.images.length > 1 ? "s" : ""}]` : ""}`
    : m.role === "tool" ? `Result of ${m.toolName}: ${m.content.slice(0, 2500)}`
    : `Assistant: ${m.content}${m.toolCalls?.length ? ` [used ${m.toolCalls.map((c) => `${c.name}(${JSON.stringify(c.args).slice(0, 400)})`).join(", ")}]` : ""}`).join("\n\n");
  const answer = await askModel({
    ...found, signal, tools: [], onText: () => {}, onThinking: () => {},
    messages: [
      { role: "system", content: "You compress conversations so they can be continued later. Write only the summary." },
      { role: "user", content: `${chat.summary ? `Summary of what came before:\n${chat.summary}\n\n` : ""}The conversation since:\n\n${said}\n\nSummarize all of it in at most 350 words for the assistant who continues it: what the user wants and prefers, every fact, name, date and number that may be needed again, what the tools returned (trips, routes, what was shown to the user or accepted), what was decided, and anything still open. No preamble.` },
    ],
  });
  if (!answer.text.trim()) return false;
  chat.summary = answer.text.trim();
  chat.summarized = cut;
  return true;
}

/** What a tool is told besides its arguments: the chat, what the person picked to talk about (when it's this app's),
 *  and the model that's answering. */
function contextFor(chat: Chat, app: LiveApp | undefined, found: { provider: Provider; model: string } | null): Omit<RunContext, "signal" | "status"> {
  return {
    chat: chat.id,
    ...(chat.focus && app && chat.focus.app === app.id ? { focus: chat.focus.value } : {}),
    ...(found ? { model: { kind: found.provider.kind === "ollama" ? "ollama" : found.provider.kind === "claude" ? "claude-code" : found.provider.cloud || "openai-compatible", baseUrl: found.provider.baseUrl, name: found.model, local: found.provider.local } } : {}),
  };
}

/** A button on a card that calls one of the app's tools directly (Apply, Accept): the action is looked up in the saved
 *  card, so only what the app put there can run. The tool's card replaces the one the button was on, and the model is
 *  told what the person did, for the rest of the conversation. */
export async function runAction(ref: ActionRef, model: string): Promise<ActionResult> {
  const chat = readChat(ref.chatId);
  let part: Extract<Part, { type: "tool" }> | undefined;
  for (const m of chat?.messages || []) for (const p of m.parts || []) if (p.type === "tool" && p.id === ref.partId) part = p;
  const action = (ref.row == null ? part?.card?.actions : part?.card?.rows?.[ref.row]?.actions)?.[ref.index];
  if (!chat || !part || !action || action.do !== "call") throw new Error("That button isn't in this chat any more.");
  const app = (await liveApps()).find((a) => a.id === part!.app), tool = app?.tools.find((t) => t.name === `${app.id}_${action.tool}`);
  if (!app?.running || !tool) throw new Error(`${app?.name || "The app"} isn't running, or no longer offers that.`);
  const out = await tool.run(action.args || {}, { ...contextFor(chat, app, findModel(model)), byPerson: true, signal: AbortSignal.timeout(180_000), status: () => {} });
  if (out.card) part.card = out.card;
  chat.history.push({ role: "user", content: `(I pressed "${action.label}" on the card "${part.card?.title || part.label}". ${app.name} answered: ${out.text.slice(0, 1500)})` });
  chat.history.push({ role: "assistant", content: "Noted." });
  chat.updatedAt = Date.now();
  writeChat(chat);
  return { app: app.id, ...(out.card ? { card: out.card } : {}), ...(out.open !== undefined ? { open: out.open } : {}) };
}

export interface TurnRequest {
  chatId?: string; text: string; images: Picture[]; model: string; tools: boolean;
  /** What the chat is about from now on ("Ask about this trip"); null: nothing in particular any more; unset: as it was. */
  focus?: Focus | null;
  /** Deep research: research the question on the web and answer with a report that cites every source. */
  research?: boolean;
  /** Code mode: the turn is run by the Claude Code harness in this folder (a chat that already works in a folder keeps
   *  it while it's there), allowed this much without asking. */
  code?: { folder: string; allow: CodeAllow };
  /** The message comes from another chat of the project (its chat_send or chat_start), not from the person: it's
   *  marked so in the chat, and the model is told who wrote it. */
  from?: FromChat;
  /** The turn is sent again because its answer never came (the page's Retry): the question and its empty or failed
   *  answer are replaced by this one, not added to. */
  retry?: boolean;
  /** The person's message at this place in the chat is sent anew, changed (the page's Edit): it and everything after it
   *  are replaced by this turn. */
  redo?: number;
  /** Conversation mode (server/talk.ts): answered by the conversation model, which hands the work to background tasks
   *  run by `talk.work`. */
  talk?: TalkTurn;
}

/** An answer that got nothing of it: empty (no text and no steps), cut off by the server stopping, or stopped part
 *  way. What a retry (TurnRequest.retry) replaces. */
function gotNothing(m: ChatMessage): boolean {
  if (m.role !== "assistant" || m.writing) return false;
  if (m.cut) return true;
  const parts = m.parts || [];
  if (!parts.some((p) => p.type === "text" || p.type === "thinking" || p.type === "tool" || p.type === "research" || p.type === "code")) return true;
  return parts.some((p) => "note" in p && (p.note === "Stopped" || p.note === "Cancelled" || p.note === "Cut off"));
}

/** How the model was told the person's message (one from another chat says who wrote it). */
const toldOf = (m: ChatMessage) => (m.from?.chatId ? `Message from ${m.from.title} (chat ${m.from.chatId}): ${m.text || ""}` : m.text || "");

/** Where the message at `at` (one of the person's) begins in the model's history: found by walking both in order, as
 *  the history holds more of theirs (what was picked up while it worked, buttons pressed on cards). -1: not found. */
function historyAt(chat: Chat, at: number): number {
  let h = 0;
  for (let i = 0; i <= at; i++) {
    if (chat.messages[i].role !== "user") continue;
    const told = toldOf(chat.messages[i]);
    while (h < chat.history.length && !(chat.history[h].role === "user" && chat.history[h].content === told)) h++;
    if (h >= chat.history.length) return -1;
    if (i === at) return h;
    h++;
  }
  return -1;
}

/** The chat's first `keep` messages, as a chat of its own would hold them: the model's history up to there (made again
 *  from the messages when it can't be matched), the summary while it holds nothing of what's left out, and in code mode
 *  where the harness's session goes on from: a copy of it, cut after the last answer kept. Without that answer's place
 *  in the session the harness starts afresh, told what was said (code/harness.ts). */
function upTo(chat: Chat, keep: number): Pick<Chat, "messages" | "history" | "summary" | "summarized" | "code"> {
  const messages = chat.messages.slice(0, keep), left = chat.messages.slice(keep), last = messages.at(-1);
  const h = left.length ? (left[0].role === "user" ? historyAt(chat, keep) : -1) : chat.history.length;
  const history = h >= 0 ? chat.history.slice(0, h) : messages.map((m): ModelMessage => (m.role === "user"
    ? { role: "user", content: toldOf(m), ...(m.images?.length ? { images: m.images } : {}) }
    : { role: "assistant", content: (m.parts || []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n").trim() || "(no answer)" }));
  const summed = !!chat.summary && h >= 0 && (chat.summarized || 0) <= h && !left.some((m) => m.parts?.some((p) => p.type === "summary"));
  const session = !chat.code || !keep ? undefined
    : !left.length && chat.code.session ? { session: chat.code.session, fork: {} }
    : last?.role === "assistant" && last.resume ? { session: last.resume.session, fork: { at: last.resume.at } } : undefined;
  return {
    messages, history, summary: summed ? chat.summary : undefined, summarized: summed ? chat.summarized : undefined,
    code: chat.code && { folder: chat.code.folder, allow: chat.code.allow, ...session },
  };
}

/** A new chat holding this one up to and including its message at `at` (the page's "Continue in a new chat from
 *  here"), named "<name> (fork)". `into`: the chat to fill (a new chat of the chat's project), else a new one. A chat
 *  that works elsewhere than this one did (a project's folder, for a chat in a separate copy) starts its session
 *  afresh. */
export function forkChat(chat: Chat, at: number, into = newChat()): Chat {
  if (!chat.messages[at] || chat.loop) throw new Error("That message isn't in the chat (any more).");
  const copy = structuredClone(upTo(chat, at + 1));
  const same = !!copy.code && (!into.code || path.resolve(into.code.folder) === path.resolve(copy.code.folder));
  Object.assign(into, copy, {
    title: `${chat.title.slice(0, 73)} (fork)`, updatedAt: Date.now(),
    code: into.code ? { ...into.code, ...(same && copy.code?.session ? { session: copy.code.session, fork: copy.code.fork } : {}) } : copy.code,
    ...(chat.focus ? { focus: chat.focus } : {}), ...(chat.quiet ? { quiet: true } : {}),
  });
  for (const m of into.messages) delete m.writing;
  return into;
}

/** Answers that were being written when the server stopped (a restart while developing, a crash, the computer going
 *  down): their turn never ended, so they're marked as cut off, and the model's history is made whole again. Run once,
 *  as the server starts. */
export function markCutOff() {
  for (const c of allChats()) {
    const m = c.messages.at(-1);
    if (m?.role !== "assistant" || !m.writing) continue;
    delete m.writing;
    m.cut = true;
    for (const p of m.parts || []) if ((p.type === "tool" || p.type === "code") && (p.status === "running" || p.status === "asking")) { p.status = "error"; p.note = "Cut off"; }
    if (c.history.at(-1)?.role === "user") c.history.push({ role: "assistant", content: (m.parts || []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("") || "(cut off before it answered)" });
    writeChat(c);
  }
}
markCutOff();

export async function runTurn(req: TurnRequest, send: (ev: ChatEvent) => void, signal: AbortSignal, inbox?: Inbox) {
  const found = findModel(req.model);
  if (!found) throw new Error("Pick a model first (Settings → Local models or Online models adds them).");
  const chat = (req.chatId && readChat(req.chatId)) || newChat();
  // A new chat is named after its first message (without the contents of attached text files, or the references to code).
  // (A project's chat that was given a name when it was made keeps it.)
  if (!chat.messages.length && (!chat.title || chat.title === "New chat")) chat.title =req.text.replace(/\n*\[File: [^\]\n]+\]\n```\n[\s\S]*?\n```/g, "").replace(/\n*\[Reference: [^\n]*\](?:\n(`{3,})[^\n]*\n[\s\S]*?\n\1)?/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || (req.images.length ? "A picture" : "New chat");
  if (req.focus !== undefined) chat.focus = req.focus;
  // A retry of a turn whose answer never came: that question and its empty or failed answer are replaced by this
  // turn, not added to — the page kept its copy of the message, so the chat must hold one of each.
  if (req.retry) {
    const last = chat.messages.at(-1), asked = chat.messages.at(-2);
    if (last?.role === "assistant" && asked?.role === "user" && gotNothing(last)) {
      chat.messages.length -= 2;
      // (And the model's history: the question and everything after it — the answer, tool results, "(no answer)" —
      // go with it; this turn's question takes their place.)
      const from = chat.history.findLastIndex((m) => m.role === "user");
      if (from >= 0) chat.history.length = from;
    }
  }
  // One of the person's earlier messages, changed and sent anew: it and everything after it go (in code mode the
  // harness goes on from the answer before it), and this turn takes their place. (Files the dropped steps changed stay.)
  if (req.redo != null) {
    const m = chat.messages[req.redo];
    if (!m || m.role !== "user" || m.from || chat.loop) throw new Error("That message can't be changed and sent again.");
    Object.assign(chat, upTo(chat, req.redo));
  }
  send({ type: "chat", id: chat.id, title: chat.title });
  // Conversation mode: news of a task is marked as coming from it; the conductor's tools are the tasks' (talk.ts).
  // (Its news is said once: a turn started again from this request, for what was sent meanwhile, is the person's.)
  const talk = req.talk;
  if (talk?.news) { const task = readChat(talk.news); req.from = { chatId: talk.news, title: task?.title || "A task" }; req.talk = { work: talk.work }; }

  // Which apps can help right now: switched on, running, and for this model (mail isn't shown to a model over the
  // internet unless that's allowed).
  const apps = talk ? [talkApp(chat.id, talk)] : req.tools && !req.code ? (await liveApps()).filter((a) => a.enabled && a.running && (!a.offeredTo || a.offeredTo(found.provider))) : [];
  // (Tools that are only for buttons on cards are never offered to the model.)
  let tools: LiveTool[] = apps.flatMap((a) => a.tools.filter((t) => !t.hidden));
  const appOf = (tool: string) => apps.find((a) => a.tools.some((t) => t.name === tool));
  /** How often each tool failed in this turn: a model that keeps trying the same thing is stopped. */
  const failed = new Map<string, number>();

  const now = Date.now();
  const images = req.images.length ? { images: req.images } : {};
  // (A message from no chat is the loop's own, a round of Keep going: it reads as it is.)
  const text = req.from?.chatId ? `Message from ${req.from.title} (chat ${req.from.chatId}): ${req.text}` : req.text;
  chat.messages.push({ role: "user", text: req.text, ...images, at: now, ...(req.from ? { from: req.from } : {}) });
  chat.history.push({ role: "user", content: text, ...images });
  const reply: ChatMessage = { role: "assistant", parts: [], model: req.model, at: now, writing: true };
  chat.messages.push(reply);
  const parts = reply.parts!;
  // (Renamed meanwhile, on the page: the name on disk is kept, not this turn's copy of it.)
  let named = readChat(chat.id)?.title ?? chat.title;
  // (And its loop, which server/loop.ts writes while the turn runs: what's on disk is kept, too.)
  const save = () => {
    const disk = readChat(chat.id), was = disk?.title;
    if (was && was !== named) chat.title = was;
    if (disk) { if (disk.loop) chat.loop = disk.loop; else delete chat.loop; if (disk.quiet) chat.quiet = true; else delete chat.quiet; }
    named = chat.title; chat.updatedAt = Date.now(); writeChat(chat);
  };
  save();

  /** Text and thinking grow the last part of their kind, or start one after a tool. */
  const grow = (type: "text" | "thinking", delta: string) => {
    const last = parts.at(-1);
    if (last?.type === type) last.text += delta; else parts.push({ type, text: delta });
    send({ type, delta });
  };

  /** What the person sent while this turn works, taken now: it shows in the answer where the model got it, and the
   *  model reads it as their next message. False: nothing waited. */
  const takeQueued = (): boolean => {
    let any = false;
    for (let q = inbox?.next(); q; q = inbox?.next()) {
      const pictures = q.images?.length ? { images: q.images } : {};
      parts.push({ type: "queued", id: q.id, text: q.text, ...pictures });
      send({ type: "queued", id: q.id, text: q.text, ...pictures });
      chat.history.push({ role: "user", content: q.text, ...pictures });
      any = true;
    }
    if (any) save();
    return any;
  };

  try {
    // Too long for the model by now: the older messages are summarized first (keeping the last exchange, or when even
    // that is too much, only the message just sent).
    for (const keep of [2, 1]) {
      const use = contextUse(chat, found.provider);
      if (use.used <= use.budget) break;
      if (await compactChat(chat, found, signal, keep)) { parts.push({ type: "summary", text: chat.summary! }); send({ type: "summary", text: chat.summary! }); save(); }
    }
    // Deep research: the question is researched on the web and answered with a report (research.ts), not by the
    // model and its tools.
    // Code mode: the harness works in the chat's folder with this model behind it (code/harness.ts), its steps as parts.
    if (req.code) await runCode({ inbox, chat, text, folder: chat.code?.folder && fs.existsSync(chat.code.folder) ? chat.code.folder : req.code.folder, allow: req.code.allow, found, signal, send, save, parts, grow });
    else if (req.research) await runResearch({ chat, question: req.text, found, signal, send, save, parts, grow });
    else for (let round = 0; round < MAX_ROUNDS; round++) {
      const picked = chat.focus && apps.find((a) => a.id === chat.focus!.app);
      const about = picked ? `\n\nThe user picked "${chat.focus!.label}" in ${picked.name} to talk about: questions are about that unless they name something else. Use ${picked.name}'s tools to read it rather than guessing; they know which one is meant.` : "";
      const system = (talk ? talkSystem(chat, talk) : systemPrompt(apps) + about) + (chat.summary ? `\n\nEarlier in this conversation (summarized, the messages themselves are no longer shown to you):\n${chat.summary}` : "");
      const messages: ModelMessage[] = [{ role: "system", content: system }, ...chat.history.slice(chat.summarized || 0)];
      const ask = (defs: ToolDef[]) => askModel({
        ...found, messages, signal,
        tools: defs.map(({ name, description, parameters }) => ({ name, description, parameters })),
        onText: (d) => grow("text", d), onThinking: (d) => grow("thinking", d),
      });
      let answer;
      try { answer = await ask(tools); }
      catch (e) {
        if (!(e instanceof NoToolsError) || !tools.length) throw e;
        // A model that can't call tools still answers, just without the apps.
        send({ type: "notice", text: "This model can't use tools, so it answers without your apps. Pick another model for app questions." });
        tools = [];
        answer = await ask([]);
      }
      chat.history.push({ role: "assistant", content: answer.text, ...(answer.toolCalls.length ? { toolCalls: answer.toolCalls } : {}) });
      // Through, unless the person wrote meanwhile (runs.ts keeps what they send while it works): the answer goes on
      // with that, in the same turn.
      if (!answer.toolCalls.length) { if (takeQueued()) { round = -1; continue; } break; }

      for (const call of answer.toolCalls) {
        const tool = tools.find((t) => t.name === call.name), app = appOf(call.name);
        const part: Extract<Part, { type: "tool" }> = { type: "tool", id: call.id, app: app?.id || "", name: call.name, label: tool?.label || call.name, status: "running" };
        parts.push(part);
        send({ type: "tool", part });
        let result: string;
        try {
          if (!tool) throw new Error(`There is no tool called ${call.name}.`);
          const out = await tool.run(call.args, { ...contextFor(chat, app, found), signal, status: (note) => { part.note = note; send({ type: "tool", part }); } });
          part.status = "done"; delete part.note;
          if (out.card) part.card = out.card;
          result = out.text;
        } catch (e) {
          if (signal.aborted) throw e;
          part.status = "error"; part.note = (e as Error).message;
          const times = (failed.get(call.name) || 0) + 1, all = [...failed.values()].reduce((n, x) => n + x, 0) + 1;
          failed.set(call.name, times);
          result = `The tool failed: ${(e as Error).message}${times >= 2 ? "\nIt failed again. Do not call it another time: tell the user in a sentence what went wrong and what they can do." : ""}`;
          // Still at it: no more tools this turn, so the next thing it writes is the answer.
          if (times >= 3 || all >= 4) tools = [];
        }
        send({ type: "tool", part });
        chat.history.push({ role: "tool", content: result, toolCallId: call.id, toolName: call.name });
        save();
      }
      // (Between two rounds of tools: what the person wrote meanwhile is read with the results.)
      takeQueued();
    }
  } finally {
    // Cancelled part way: a tool still marked as running is closed, and the model's history stays well-formed (every
    // tool call has its result).
    for (const p of parts) if (p.type === "tool" && p.status === "running") { p.status = "error"; p.note = "Cancelled"; }
    // (Research that stopped part way keeps the sources it had: they're still listed.)
    for (const p of parts) if (p.type === "research" && p.status === "running") { p.status = "error"; p.note = signal.aborted ? "Stopped" : "Didn't finish"; send({ type: "research", part: p }); }
    const last = chat.history.at(-1);
    // Stopped (or failed) before the answer was whole: what there is of it stands as the answer.
    if (last?.role === "user") chat.history.push({ role: "assistant", content: parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("") || "(no answer)" });
    else if (last?.role === "assistant" && last.toolCalls?.length) for (const c of last.toolCalls) chat.history.push({ role: "tool", content: "Cancelled by the user.", toolCallId: c.id, toolName: c.name });
    else if (last?.role === "tool") {
      const asked = [...chat.history].reverse().find((m) => m.role === "assistant" && m.toolCalls?.length);
      for (const c of asked?.toolCalls || []) if (!chat.history.some((m) => m.role === "tool" && m.toolCallId === c.id)) chat.history.push({ role: "tool", content: "Cancelled by the user.", toolCallId: c.id, toolName: c.name });
    }
    delete reply.writing;
    save();
  }
  // (A turn in code mode: the harness's own count of its context, when it said.)
  send({ type: "done", context: req.code ? chat.code?.context : contextUse(chat, found.provider) });
}