// One turn of the chat: the model answers, calling the apps' tools as it needs them, and everything streams to the
// page as it happens. The chat is saved after every step, so a turn that's cancelled keeps what it had.
import fs from "node:fs";
import type { ChatEvent, ChatMessage } from "../../shared/types";
import { whereLine } from "../place";
import { findModel } from "../ai";
import { runCode } from "../code/harness";
import { runResearch } from "../research";
import { tasksNow } from "../talk";
import type { Inbox } from "../runs";
import { readChat, readSettings, writeChat } from "../store";
import { ahead, aheadIs } from "./ahead";
import { openChat } from "./begin";
import { compactChat, contextUse } from "./context";
import { closeTurn } from "./end";
import { offer } from "./offer";
import { systemFor } from "./prompt";
import { runRounds } from "./rounds";
import { onScreen } from "./screen";
import type { Turn, TurnRequest } from "./types";

export async function runTurn(req: TurnRequest, send: (ev: ChatEvent) => void, signal: AbortSignal, inbox?: Inbox) {
  const found = findModel(req.model);
  if (!found) throw new Error("Pick a model first (Settings → Local models or Online models adds them).");
  const { chat, talk } = openChat(req, send);
  // (Conversation mode's "Let it think" off: the model is told not to think, and what it thinks is left out.)
  const noThink = talk?.think === false;
  // (The older part being summed up meanwhile, or not yet: the person goes first.)
  ahead.summing?.abort();

  const { everyApp, usable, kept, apps, tools: offered } = await offer(chat, found, req);
  /** What the window shows, for the model (the app in front). */
  // (And where they are in Archmarshal, for the conductor and a chat with the apps: "which app am I in?")
  const placed = talk || (req.tools && !req.code) ? whereLine(req.screen, req.chatId || "") : "";
  // (Said with the person's message, and only when it changed since it was last said: in the instructions, at the very
  // start, every step to another page made a model on this computer read the whole conversation and all the tools'
  // descriptions again, 13 s of it on 2026-12-14.)
  const told = talk?.just
    ? ""
    : [placed, onScreen(req.screen, everyApp), talk ? tasksNow(chat) : ""].filter(Boolean).join("\n\n");
  const note = told ? `[From Archmarshal, not written by the user. It counts until the next such note.]\n${told}` : "";
  const saidBefore = chat.history.slice(chat.summarized || 0).findLast((m) => m.note)?.note || "";
  const listed = apps.flatMap((a) => a.tools.filter((t) => !t.hidden && t.listed));
  const now = Date.now();
  const images = req.images.length ? { images: req.images } : {};
  // (A message from no chat is the loop's own, a round of Keep going: it reads as it is.)
  const text = req.from?.chatId ? `Message from ${req.from.title} (chat ${req.from.chatId}): ${req.text}` : req.text;
  chat.messages.push({ role: "user", text: req.text, ...images, at: now, ...(req.from ? { from: req.from } : {}) });
  chat.history.push({ role: "user", content: text, ...images, ...(note && note !== saidBefore ? { note } : {}) });
  const reply: ChatMessage = { role: "assistant", parts: [], model: req.model, at: now, writing: true };
  chat.messages.push(reply);
  const parts = reply.parts!;
  // (Renamed meanwhile, on the page: the name on disk is kept, not this turn's copy of it.)
  let named = readChat(chat.id)?.title ?? chat.title;
  // (And its loop, which server/loop/ writes while the turn runs: what's on disk is kept, too.)
  const save = () => {
    const disk = readChat(chat.id),
      was = disk?.title;
    if (was && was !== named) chat.title = was;
    if (disk) {
      if (disk.loop) chat.loop = disk.loop;
      else delete chat.loop;
      if (disk.quiet) chat.quiet = true;
      else delete chat.quiet;
    }
    // (And its project, when it was put in one meanwhile: own/chats.ts, chat_to_project, may do that to this very chat.)
    if (disk?.project && !chat.project)
      Object.assign(chat, {
        project: disk.project,
        place: disk.place,
        color: disk.color,
        ...(disk.code
          ? { code: { ...chat.code, ...disk.code, ...(chat.code?.session ? { session: chat.code.session } : {}) } }
          : {}),
      });
    named = chat.title;
    chat.updatedAt = Date.now();
    writeChat(chat);
  };
  save();

  /** Text and thinking grow the last part of their kind, or start one after a tool. */
  const grow = (type: "text" | "thinking", delta: string) => {
    const last = parts.at(-1);
    if (last?.type === type) last.text += delta;
    else parts.push({ type, text: delta });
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
  const t: Turn = {
    req,
    chat,
    found,
    signal,
    send,
    save,
    parts,
    grow,
    takeQueued,
    talk,
    noThink,
    everyApp,
    usable,
    kept,
    apps,
    listed,
    tools: offered,
    failed: new Map(),
  };

  try {
    // Too long for the model by now: the older messages are summarized first (keeping the last exchange, or when even
    // that is too much, only the message just sent).
    const base = Math.ceil(
      (JSON.stringify(t.tools.map(({ name, description, parameters }) => ({ name, description, parameters }))).length +
        (req.code ? 0 : systemFor(chat, talk, { apps, usable, kept }, "").length)) /
        3.5,
    );
    if (!req.code && found.provider.kind === "ollama" && base + 3000 > readSettings().ai.numCtx)
      send({
        type: "notice",
        text: `The tools alone take about ${Math.round(base / 1000)}k tokens, and Ollama reads ${Math.round(readSettings().ai.numCtx / 1000)}k at most: it may miss some of them. Raise the context in Settings → Local models, or switch Agent off.`,
      });
    for (const keep of [2, 1]) {
      const use = contextUse(chat, found.provider, talk?.most, base);
      if (use.used <= use.budget) break;
      if (await compactChat(chat, found, signal, keep)) {
        parts.push({ type: "summary", text: chat.summary! });
        send({ type: "summary", text: chat.summary! });
        save();
      }
    }
    // Deep research: the question is researched on the web and answered with a report (research.ts), not by the
    // model and its tools.
    // Code mode: the harness works in the chat's folder with this model behind it (code/harness.ts), its steps as parts.
    if (req.code)
      await runCode({
        inbox,
        chat,
        text,
        folder: chat.code?.folder && fs.existsSync(chat.code.folder) ? chat.code.folder : req.code.folder,
        allow: req.code.allow,
        found,
        signal,
        send,
        save,
        parts,
        grow,
        // (Deep research in a folder: the model looks at the project first, then has it researched.)
        ...(req.research && !chat.loop
          ? {
              research: (question: string, project: string) =>
                runResearch({ chat, question, project, found, signal, send, save, parts, grow }),
            }
          : {}),
      });
    else if (req.research) await runResearch({ chat, question: req.text, found, signal, send, save, parts, grow });
    else await runRounds(t);
  } finally {
    closeTurn(t, reply);
  }
  if (talk && found.provider.id === "strata") await aheadIs(chat.id);
  // (A turn in code mode: the harness's own count of its context, when it said.)
  send({ type: "done", context: req.code ? chat.code?.context : contextUse(chat, found.provider, talk?.most) });
}
