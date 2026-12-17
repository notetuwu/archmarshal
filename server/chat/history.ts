// A chat's messages and the model's history of them: what a retry replaces, forking a chat, answers cut off.
import path from "node:path";
import type { Chat, ChatMessage, ModelMessage } from "../../shared/types";
import { chatInfos, newChat, readChat, writeChat } from "../store";

/** An answer that got nothing of it: empty (no text and no steps), cut off by the server stopping, or stopped part
 *  way. What a retry (TurnRequest.retry) replaces. */
export function gotNothing(m: ChatMessage): boolean {
  if (m.role !== "assistant" || m.writing) return false;
  if (m.cut) return true;
  const parts = m.parts || [];
  if (
    !parts.some(
      (p) =>
        p.type === "text" || p.type === "thinking" || p.type === "tool" || p.type === "research" || p.type === "code",
    )
  )
    return true;
  return parts.some((p) => "note" in p && (p.note === "Stopped" || p.note === "Cancelled" || p.note === "Cut off"));
}

/** How the model was told the person's message (one from another chat says who wrote it). */
export const toldOf = (m: ChatMessage) =>
  m.from?.chatId ? `Message from ${m.from.title} (chat ${m.from.chatId}): ${m.text || ""}` : m.text || "";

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
export function upTo(chat: Chat, keep: number): Pick<Chat, "messages" | "history" | "summary" | "summarized" | "code"> {
  const messages = chat.messages.slice(0, keep),
    left = chat.messages.slice(keep),
    last = messages.at(-1);
  const h = left.length ? (left[0].role === "user" ? historyAt(chat, keep) : -1) : chat.history.length;
  const history =
    h >= 0
      ? chat.history.slice(0, h)
      : messages.map((m): ModelMessage =>
          m.role === "user"
            ? { role: "user", content: toldOf(m), ...(m.images?.length ? { images: m.images } : {}) }
            : {
                role: "assistant",
                content:
                  (m.parts || [])
                    .flatMap((p) => (p.type === "text" ? [p.text] : []))
                    .join("\n\n")
                    .trim() || "(no answer)",
              },
        );
  const summed =
    !!chat.summary &&
    h >= 0 &&
    (chat.summarized || 0) <= h &&
    !left.some((m) => m.parts?.some((p) => p.type === "summary"));
  const session =
    !chat.code || !keep
      ? undefined
      : !left.length && chat.code.session
        ? { session: chat.code.session, fork: {} }
        : last?.role === "assistant" && last.resume
          ? { session: last.resume.session, fork: { at: last.resume.at } }
          : undefined;
  return {
    messages,
    history,
    summary: summed ? chat.summary : undefined,
    summarized: summed ? chat.summarized : undefined,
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
    title: `${chat.title.slice(0, 73)} (fork)`,
    updatedAt: Date.now(),
    code: into.code
      ? { ...into.code, ...(same && copy.code?.session ? { session: copy.code.session, fork: copy.code.fork } : {}) }
      : copy.code,
    ...(chat.focus ? { focus: chat.focus } : {}),
    ...(chat.quiet ? { quiet: true } : {}),
  });
  for (const m of into.messages) delete m.writing;
  return into;
}

/** Answers that were being written when the server stopped (a restart while developing, a crash, the computer going
 *  down): their turn never ended, so they're marked as cut off, and the model's history is made whole again. Run once,
 *  as the server starts. */
export function markCutOff() {
  for (const info of chatInfos().filter((x) => x.writing)) {
    const c = readChat(info.id),
      m = c?.messages.at(-1);
    if (!c || m?.role !== "assistant" || !m.writing) continue;
    delete m.writing;
    m.cut = true;
    for (const p of m.parts || [])
      if ((p.type === "tool" || p.type === "code") && (p.status === "running" || p.status === "asking")) {
        p.status = "error";
        p.note = "Cut off";
      }
    if (c.history.at(-1)?.role === "user")
      c.history.push({
        role: "assistant",
        content:
          (m.parts || []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("") ||
          "(cut off before it answered)",
      });
    writeChat(c);
  }
}
markCutOff();
