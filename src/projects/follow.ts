// Following a turn that runs on the server: whether turns run there by themselves at all, and the events of one as they
// come (re-exported by runs.ts, where the rest of what the page knows of projects and runs lives).
import { readLines } from "../eventSocket";
import type { ChatRun } from "../../shared/projects";
import type { ChatEvent } from "../../shared/types";
import { api } from "../api";

/** Whether turns run on the server by themselves (the runs routes answer): asked until they do. */
let live: Promise<boolean> | null = null;
export const runsLive = () =>
  (live ||= fetch("/api/runs")
    .then(
      (r) => r.ok,
      () => false,
    )
    .then((ok) => {
      if (!ok) live = null;
      return ok;
    }));

/** Follows the turn a chat is running: every event from its start, then as they come, until it's through (or `signal`
 *  stops the watching: the turn itself goes on). When nothing runs, there is just a "done". True: it ended with its
 *  "done" (or an error said why); false: the stream broke off, or went silent while the server says the chat is idle
 *  (the server started again in the middle of the turn), so what's shown may not be all of it. */
/** `since`: when the turn that's followed started, when that's known: once the server says the chat is on another
 *  turn (it started again in the middle, and the chat went on), this one is over, whatever its stream says or doesn't. */
export async function followRun(
  chatId: string,
  onEvent: (ev: ChatEvent) => void,
  signal: AbortSignal,
  since?: number,
): Promise<boolean> {
  const own = new AbortController(),
    stopped = () => own.abort();
  signal.addEventListener("abort", stopped);
  let last = Date.now(),
    ended = false;
  const watch = window.setInterval(async () => {
    if (Date.now() - last < 20_000) return;
    last = Date.now();
    const runs = await api<ChatRun[]>("/api/runs").catch(() => null);
    const now = runs?.find((r) => r.chatId === chatId),
      state = now?.state;
    if (runs && ((state !== "working" && state !== "waiting") || (since && now!.since !== since))) own.abort();
  }, 5000);
  try {
    // (Over the tab's WebSocket, src/eventSocket.ts: a chat being followed doesn't hold one of the browser's six
    // connections to the server, which opening another chat needs.)
    await readLines(
      `/api/runs/${encodeURIComponent(chatId)}/events`,
      (line) => {
        last = Date.now();
        try {
          const ev = JSON.parse(line) as ChatEvent;
          if (ev.type === "done" || ev.type === "error") ended = true;
          onEvent(ev);
        } catch {
          /* a broken line: skipped */
        }
      },
      own.signal,
    );
  } catch (e) {
    if (signal.aborted || !own.signal.aborted) throw e;
  } finally {
    clearInterval(watch);
    signal.removeEventListener("abort", stopped);
  }
  return ended;
}
