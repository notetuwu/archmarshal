// Starting a turn without a page, and what follows when it's through: what the person or other chats sent meanwhile.
import type { Queued } from "../../shared/projects";
import type { ChatEvent } from "../../shared/types";
import { runTurn } from "../chat";
import { readChat } from "../store";
import { Inbox } from "./inbox";
import { doingOf, keep } from "./events";
import { Busy, live, queued, tell, type Live, type Request } from "./state";

/** Starts a turn without a page; resolves with the chat's id once it has one. Throws when that chat already runs
 *  (Busy), unless it's a message from another chat: that one waits its turn. */
export async function startRun(req: Request, waiting: Queued[] = []): Promise<string> {
  if (req.chatId && live.has(req.chatId)) {
    if (!req.from) throw new Busy();
    queued.set(req.chatId, [...(queued.get(req.chatId) || []), req]);
    return req.chatId;
  }
  const run: Live = {
    chatId: req.chatId || "",
    req,
    events: [],
    watchers: new Set(),
    cancel: new AbortController(),
    over: Promise.resolve(),
    inbox: new Inbox(),
  };
  for (const q of waiting) run.inbox.queue.push(q);
  // (Without the pictures: the list in the left bar is told every change.)
  run.inbox.changed = () => {
    if (run.chatId && live.get(run.chatId) === run) tell(run.chatId, { queue: run.inbox.queue.map((q) => ({ ...q })) });
  };
  let ended = false;
  const send = (ev: ChatEvent) => {
    if (ended) return;
    if (ev.type === "chat" && !run.chatId) {
      run.chatId = ev.id;
      // (Two turns of one chat started in the same moment: the second is told so.)
      if (live.has(run.chatId)) {
        ended = true;
        return;
      }
      live.set(run.chatId, run);
      tell(run.chatId, {
        state: "working",
        since: Date.now(),
        model: req.model,
        doing: undefined,
        ...(req.from?.chatId ? { startedBy: req.from.chatId } : {}),
      });
    }
    if (ev.type === "done" || ev.type === "error") ended = true;
    keep(run.events, ev);
    if (run.chatId) doingOf(run, ev);
    for (const w of run.watchers) w(ev);
  };
  if (run.chatId) {
    live.set(run.chatId, run);
    tell(run.chatId, {
      state: "working",
      since: Date.now(),
      model: req.model,
      doing: undefined,
      ...(req.from?.chatId ? { startedBy: req.from.chatId } : {}),
    });
  }
  // (The turn's first steps, up to naming the chat, happen before this call returns: a turn that can't even start, no
  // model picked, fails here and now.)
  const turn = runTurn(req, send, run.cancel.signal, run.inbox);
  run.inbox.changed();
  if (!run.chatId || live.get(run.chatId) !== run) {
    run.cancel.abort(new Error("Cancelled"));
    await turn.then(
      () => {},
      (e) => {
        if (!run.chatId) throw e;
      },
    );
    throw new Busy();
  }
  const id = run.chatId;
  run.over = turn
    .then(
      () => {
        tell(id, { state: "idle", since: Date.now(), doing: undefined, helpers: undefined });
      },
      (e) => {
        const stopped = run.cancel.signal.aborted;
        tell(
          id,
          stopped
            ? { state: "idle", since: Date.now(), doing: undefined, helpers: undefined }
            : {
                state: "error",
                since: Date.now(),
                doing: String((e as Error).message || e).slice(0, 300),
                helpers: undefined,
              },
        );
        // (A turn that was stopped just ends, as it always did for the page that stopped it.)
        send(stopped ? { type: "done" } : { type: "error", error: (e as Error).message });
      },
    )
    .then(() => {
      ended = true;
      live.delete(id);
      // What the person sent and the turn didn't get to (or was stopped for): the next turn is that, at once. Stopped by
      // the person, too: Stop ends what it's doing, and it goes on with the next message they had waiting (as Claude Code
      // does); the rest of the queue stays behind that one.
      run.inbox.close();
      const rest = [...(run.then ? [run.then] : []), ...run.inbox.queue.filter((q) => q.id !== run.then?.id)];
      tell(id, { queue: undefined });
      if (rest.length) {
        const chat = readChat(id),
          code = run.req.code && chat?.code ? { folder: chat.code.folder, allow: chat.code.allow } : run.req.code;
        const { from: _from, focus: _focus, research: _research, retry: _retry, redo: _redo, ...base } = run.req;
        return void startRun(
          { ...base, chatId: id, text: rest[0].text, images: rest[0].images || [], ...(code ? { code } : {}) },
          rest.slice(1),
        ).catch((e) =>
          tell(id, { state: "error", since: Date.now(), doing: String((e as Error).message || e).slice(0, 300) }),
        );
      }
      // A message from another chat that came meanwhile: its turn starts now.
      const next = queued.get(id)?.shift();
      if (!queued.get(id)?.length) queued.delete(id);
      if (next)
        void startRun(next).catch((e) =>
          tell(id, { state: "error", since: Date.now(), doing: String((e as Error).message || e).slice(0, 300) }),
        );
    });
  return id;
}
