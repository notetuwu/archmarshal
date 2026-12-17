// The person's OK for one of Archmarshal's own tools (tools.ts), where it waits in the server. Kept apart from the
// registry, with nothing imported, so the harness and the chat can reach it without pulling the tools in.
//
// - A plain chat: the tool's part is "asking" and the turn waits here until POST /api/code/approve (the same route as
//   code mode's steps: harness.approve hands on what isn't its own) says yes or no, or the turn is stopped.
// - A code chat: the harness's own asking step is used (harness.askStep); nothing of it is here.
// - The conversation's conductor: nothing waits; what it would do is kept here as `proposed`, it asks aloud, and the
//   person's answer in a later message of theirs settles it (tools.ts, confirm_change).
import type { Made } from "../../shared/types";

const waiting = new Map<string, (yes: boolean) => void>();
const keyOf = (chatId: string, id: string) => `${chatId}\n${id}`;

/** Waits for the person's yes or no to part `id` of the chat; no when the turn is stopped meanwhile. */
export function waitForOk(chatId: string, id: string, signal?: AbortSignal): Promise<boolean> {
  return new Promise((done) => {
    const key = keyOf(chatId, id);
    const settle = (yes: boolean) => {
      if (waiting.get(key) === settle) waiting.delete(key);
      signal?.removeEventListener("abort", no);
      done(yes);
    };
    const no = () => settle(false);
    if (signal?.aborted) return done(false);
    waiting.set(key, settle);
    signal?.addEventListener("abort", no, { once: true });
  });
}

/** The person's answer to a part that waits here. False: nothing was waiting for it. */
export function answerOk(chatId: string, id: string, yes: boolean): boolean {
  const settle = waiting.get(keyOf(chatId, id));
  if (!settle) return false;
  settle(yes);
  return true;
}

/** What a tool made in a code chat, until the harness's step of that call takes it (the call's answer reaches the
 *  harness after this, through the MCP line). By chat, then tool. */
const made = new Map<string, Made[]>();
export function noteMade(chatId: string, tool: string, m: Made) {
  made.set(keyOf(chatId, tool), [...(made.get(keyOf(chatId, tool)) || []), m].slice(-8));
}
export function takeMade(chatId: string, tool: string): Made | undefined {
  const list = made.get(keyOf(chatId, tool)),
    m = list?.shift();
  if (list && !list.length) made.delete(keyOf(chatId, tool));
  return m;
}
