// The runs' own state: the turns running now, what each chat is doing, what waits, and the pages that watch.
// Every part of runs/ reads and changes it here, and only here.
import type http from "node:http";
import type { ChatRun, Queued } from "../../shared/projects";
import type { ChatEvent } from "../../shared/types";
import type { TurnRequest } from "../chat";
import type { Inbox } from "./inbox";

export type Request = TurnRequest & { from?: { chatId: string; title: string } };

/** A turn that runs now: its events so far (what a page that comes later is given first), who watches, and what the
 *  person sent meanwhile. `then`: the message it was stopped for ("send now" to a chat that can't be interrupted). */
export interface Live {
  chatId: string;
  req: Request;
  events: ChatEvent[];
  watchers: Set<(ev: ChatEvent) => void>;
  cancel: AbortController;
  over: Promise<void>;
  inbox: Inbox;
  then?: Queued;
  stopped?: boolean;
}
export const live = new Map<string, Live>();
/** What every chat that has run since the server started is doing. */
export const states = new Map<string, ChatRun>();
/** Messages from other chats to a chat that is working: each starts a turn of its own once the one before is through. */
export const queued = new Map<string, Request[]>();
export const pages = new Set<http.ServerResponse>();
/** How many pages follow along right now (each open window of the app keeps one connection here). */
export const pagesWatching = () => pages.size;

/** That chat already has a turn running (409). */
export class Busy extends Error {
  constructor() {
    super("This chat is still working. Wait for it, or stop it first.");
  }
}

/** Two lists alike: most events leave them as they were (the same list, or none), so they're only written out to be
 *  compared when they're two lists of the same length. */
const sameList = (a?: object[], b?: object[]) =>
  a === b || (!!a && !!b && a.length === b.length && JSON.stringify(a) === JSON.stringify(b));

export function tell(chatId: string, patch: Partial<ChatRun>) {
  const had = states.get(chatId),
    now: ChatRun = { ...(had || { chatId, state: "idle", since: Date.now() }), ...patch };
  if (patch.doing === undefined && "doing" in patch) delete now.doing;
  if (!now.queue?.length) delete now.queue;
  if (!now.helpers?.length) delete now.helpers;
  if (
    had &&
    had.state === now.state &&
    had.doing === now.doing &&
    had.since === now.since &&
    sameList(had.queue, now.queue) &&
    sameList(had.helpers, now.helpers)
  )
    return;
  states.set(chatId, now);
  for (const res of pages) {
    try {
      res.write(`data: ${JSON.stringify(now)}\n\n`);
    } catch {
      pages.delete(res);
    }
  }
}
