// The chats tools' shared helpers: reading what a model said, and how a chat is named and what it's doing.
import type { Chat } from "../../../shared/types";
import * as projects from "../../projects";
import { runStates } from "../../runs";

export const MAX_STARTS = 4,
  MAX_SENDS = 12,
  MAX_LEVELS = 3,
  MAX_HOPS = 8,
  MAX_WAIT = 30 * 60_000;

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
/** A message as it is sent: line breaks kept. */
export const said = (v: unknown, max = 100_000) =>
  typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
export const quote = (s: string, max = 160) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
export const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace("T", " ");
export const yes = (v: unknown) => v === true || v === "true";

export const modelOf = (chat: Chat) => chat.messages.findLast((m) => m.role === "assistant" && m.model)?.model || "";
export const nameOf = (id: string) => id.slice(id.indexOf("::") + 2) || id;
/** What a chat is doing now: working, waiting (for the person), error, or idle (finished, or never ran since the start). */
export function stateOf(id: string) {
  const r = runStates().find((x) => x.chatId === id);
  const state = r?.state || "idle";
  return { state, doing: (state !== "idle" && r?.doing) || "" };
}
const STATE_WORDS: Record<string, string> = {
  working: "working",
  waiting: "waiting for the user",
  error: "stopped with an error",
  idle: "finished",
};
export const stateWords = (id: string) => {
  const s = stateOf(id);
  return `${STATE_WORDS[s.state] || s.state}${s.doing ? ` (${s.doing})` : ""}`;
};
export const projectOf = (c: Chat) => (c.project ? projects.readProject(c.project) : null);
export const madeOf = (c: Chat) => ({
  kind: "chat" as const,
  id: c.id,
  name: c.title,
  ...(c.project ? { project: c.project } : {}),
});
