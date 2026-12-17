// What keeps chats that start and message each other from going on without end: levels, hops, a turn's counts and
// who waits for whom (the waiting itself too).
import type { Chat } from "../../../shared/types";
import { runDone, runStates } from "../../runs";
import { type ChatInfo, chatInfo } from "../../store";
import { Refused } from "../where";
import { MAX_WAIT } from "./helpers";

/** How many chats stand above this one (the one that started it, the one that started that…). */
export function levelOf(chat: Chat): number {
  let n = 0;
  for (let c: Chat | ChatInfo | null = chat; c?.startedBy && n < 10; n++) c = chatInfo(c.startedBy);
  return n;
}
/** How many messages from other chats this chat got since the user last wrote in it: chats that keep messaging each
 *  other without the user are stopped. */
export function hopsOf(me: Chat): number {
  let n = 0;
  for (let i = me.messages.length - 1; i >= 0; i--) {
    const m = me.messages[i];
    if (m.role !== "user") continue;
    if (!m.from) break;
    if (m.from.chatId) n++;
  }
  return n;
}

/** What a chat did in the turn that runs now (or last ran): counted, so one turn can't start or send without end. */
const turns = new Map<string, { since: number; starts: number; sends: number; goes: number }>();
export function turnOf(chatId: string) {
  const since = runStates().find((r) => r.chatId === chatId)?.since ?? 0;
  let t = turns.get(chatId);
  if (!t || t.since !== since) {
    t = { since, starts: 0, sends: 0, goes: 0 };
    turns.set(chatId, t);
  }
  return t;
}
/** Chats that wait for another's answer right now (chat → the one it waits for): two that wait for each other never end. */
export const waitsFor = new Map<string, string>();

/** Waits for a chat's answer on behalf of another (marked as waiting meanwhile). */
export async function answerOf(me: string, chatId: string, signal?: AbortSignal): Promise<string> {
  waitsFor.set(me, chatId);
  const late = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(MAX_WAIT)]);
  try {
    const answer = await runDone(chatId, late);
    if (signal?.aborted) throw new Refused("Stopped.");
    if (late.aborted)
      return `It is still working after ${MAX_WAIT / 60_000} minutes. It goes on by itself: look again later with chat_read.`;
    return answer;
  } finally {
    if (waitsFor.get(me) === chatId) waitsFor.delete(me);
  }
}
