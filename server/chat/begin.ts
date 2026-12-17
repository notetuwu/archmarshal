// The start of a turn: the chat it's in, named, and what a retry, an edit or news of a task changes first.
import type { ChatEvent } from "../../shared/types";
import { noteBrowser } from "../own/settings";
import { newChat, readChat } from "../store";
import { gotNothing, upTo } from "./history";
import type { TurnRequest } from "./types";

/** The chat a turn is in, ready for it (the page is told which). Also gives the turn's conversation mode as it was
 *  asked, before news of a task was marked as such in `req`. */
export function openChat(req: TurnRequest, send: (ev: ChatEvent) => void) {
  const chat = (req.chatId && readChat(req.chatId)) || newChat();
  // A new chat is named after its first message (without the contents of attached text files, or the references to code).
  // (A project's chat that was given a name when it was made keeps it.)
  if (!chat.messages.length && (!chat.title || chat.title === "New chat"))
    chat.title =
      req.text
        .replace(/\n*\[File: [^\]\n]+\]\n```\n[\s\S]*?\n```/g, "")
        .replace(/\n*\[Reference: [^\n]*\](?:\n(`{3,})[^\n]*\n[\s\S]*?\n\1)?/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 60) || (req.images.length ? "A picture" : "New chat");
  if (req.focus !== undefined) chat.focus = req.focus;
  // A retry of a turn whose answer never came: that question and its empty or failed answer are replaced by this
  // turn, not added to — the page kept its copy of the message, so the chat must hold one of each.
  if (req.retry) {
    const last = chat.messages.at(-1),
      asked = chat.messages.at(-2);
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
    if (!m || m.role !== "user" || m.from || chat.loop)
      throw new Error("That message can't be changed and sent again.");
    Object.assign(chat, upTo(chat, req.redo));
  }
  send({ type: "chat", id: chat.id, title: chat.title });
  noteBrowser(chat.id, req.browser);
  // Conversation mode: news of a task is marked as coming from it; the conductor's tools are the tasks' (talk.ts).
  // (Its news is said once: a turn started again from this request, for what was sent meanwhile, is the person's.)
  const talk = req.talk;
  if (talk?.news) {
    const task = readChat(talk.news);
    req.from = { chatId: talk.news, title: task?.title || "A task" };
    req.talk = {
      work: talk.work,
      ...(talk.manner ? { manner: talk.manner } : {}),
      ...(talk.think === false ? { think: false } : {}),
      ...(talk.most ? { most: talk.most } : {}),
      ...(talk.just ? { just: true } : {}),
    };
  }
  return { chat, talk };
}
