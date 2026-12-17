// Every chat's loop as the page knows it, kept up to date by the server (GET /api/loop/watch): the one store of them,
// asked for, listened to and subscribed to here.
import { type Events, sharedEvents } from "../sharedEvents";
import { useSyncExternalStore } from "react";
import type { LoopState } from "../../shared/loop";
import { api } from "../api";

// ---- The loops, by chat ----
let all: Record<string, LoopState> = {};
const subs = new Set<() => void>(),
  asked = new Set<string>();
/** Told of every change: the chat, its loop now, and as it was (for the notifications, alerts.ts). */
export const changes = new Set<(chatId: string, now: LoopState, was?: LoopState) => void>();

/** A chat's loop, as the server just said it is. */
export function setLoop(chatId: string, loop?: LoopState | null) {
  if (!chatId || !loop || !Array.isArray(loop.items)) return;
  const was = all[chatId];
  all = { ...all, [chatId]: loop };
  asked.add(chatId);
  for (const f of changes) f(chatId, loop, was);
  for (const f of subs) f();
}
/** Asks for a chat's loop once (a chat that has none says so with a 404, and isn't asked again). */
export function askLoop(chatId: string, again?: boolean) {
  if (!chatId || (asked.has(chatId) && !again)) return;
  asked.add(chatId);
  api<LoopState>(`/api/loop/${encodeURIComponent(chatId)}`).then(
    (l) => setLoop(chatId, l),
    () => {},
  );
}

let es: Events | null = null,
  retry = 0;
/** The server says whenever a loop changes; when the line to it breaks (it restarts), it's taken up again, and the
 *  loops known so far are asked for anew. */
function listen() {
  if (es || typeof EventSource === "undefined") return;
  es = sharedEvents("/api/loop/watch");
  es.onmessage = (m) => {
    try {
      const d = JSON.parse(m.data) as { chatId?: string; loop?: LoopState };
      if (d?.chatId) setLoop(d.chatId, d.loop);
    } catch {
      /* not one of ours */
    }
  };
  es.onerror = () => {
    es?.close();
    es = null;
    clearTimeout(retry);
    retry = window.setTimeout(() => {
      listen();
      for (const id of Object.keys(all)) askLoop(id, true);
    }, 8000);
  };
}
const subscribe = (f: () => void) => {
  subs.add(f);
  listen();
  return () => {
    subs.delete(f);
  };
};
/** Every loop the page knows, by its chat. */
export const useLoops = () => useSyncExternalStore(subscribe, () => all);
/** One chat's loop (undefined: it has none, as far as is known). */
export const useLoop = (chatId?: string | null) => useLoops()[chatId || ""] as LoopState | undefined;
