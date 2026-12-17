// What the page is sent of a chat: the long outputs and commands of its code steps cut to their start and end (a chat
// file holds megabytes of them, and a step shows them only when opened; the page then asks for them in full). Only on
// the way to the page: the chat on disk and what the model reads stay whole.
import type { CodeStep } from "./code";
import type { Chat, ChatEvent, ChatMessage, Part } from "./types";

/** A text longer than this is cut, to its first HEAD and last TAIL characters (a command's result is at its end). */
export const CUT_OVER = 1000;
export const HEAD = 300;
export const TAIL = 600;
/** What stands where the middle was. */
export const CUT_MARK = "\n…\n";

const FIELDS = ["output", "command"] as const;

/** A step as the page is sent it. Left whole: one that runs or asks (it changes still, and the person must see all
 *  they allow) and a helper's (its report is shown as it is). */
export function cutStep(s: CodeStep): CodeStep {
  if (s.status === "running" || s.status === "asking" || s.kind === "agent") return s;
  let out: CodeStep | null = null;
  for (const k of FIELDS) {
    const v = s[k];
    if (typeof v !== "string" || v.length <= CUT_OVER) continue;
    out ||= { ...s, cut: {} };
    out[k] = v.slice(0, HEAD) + CUT_MARK + v.slice(-TAIL);
    out.cut![k] = v.length;
  }
  return out || s;
}

const cutPart = (p: Part): Part => (p.type === "code" ? cutStep(p) : p);
const cutMessage = (m: ChatMessage): ChatMessage =>
  m.parts?.some((p) => p.type === "code") ? { ...m, parts: m.parts.map(cutPart) } : m;

/** A chat as the page is sent it: without the model's history (the page never shows it), its steps cut. */
export function chatForPage<T extends Chat>(c: T): Omit<T, "history"> {
  const { history: _, ...rest } = c;
  return { ...rest, messages: c.messages.map(cutMessage) };
}

/** An event of a running turn as the page is sent it. */
export const eventForPage = (ev: ChatEvent): ChatEvent => (ev.type === "code" ? { ...ev, part: cutStep(ev.part) } : ev);

/** A chat's step by its id (the newest, should two share one), in its messages. */
export function stepIn(c: Pick<Chat, "messages">, id: string): CodeStep | undefined {
  for (let i = c.messages.length - 1; i >= 0; i--)
    for (const p of c.messages[i].parts || []) if (p.type === "code" && p.id === id) return p;
  return undefined;
}
