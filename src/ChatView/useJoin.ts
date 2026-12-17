// Joining a turn this page didn't start (the page was loaded again, another chat sent this one a message, a loop's
// next round): it's followed from its start; and looking at the chat anew when this page follows no turn.
import { useEffect, useRef } from "react";
import type { Chat } from "../../shared/types";
import type { ChatRun } from "../../shared/projects";
import { api } from "../api";
import { CATCH_UP } from "../loop/loop";
import { followRun } from "../projects/runs";
import type { C6 } from "./ctx";
import type { Late } from "./late";
import type { Shown } from "./types";

export function useJoin(c: C6, late: Late) {
  const { id, busyNow, following, roundNow, viaRun, stop, setBusy, stick, artAuto, setMessages, onEvent } = c;
  const { ended, runNow, run, loaded, drop } = c;
  /** A turn runs on the server that this page didn't start (it was loaded again meanwhile, or another chat sent this
   *  one a message): the chat is read again for what was asked, and the turn is followed from its start. */
  async function join(r: ChatRun, tries = 0) {
    const chat = id.current;
    if (!chat || busyNow.current) return;
    busyNow.current = true;
    const ctrl = new AbortController();
    following.current = { since: r.since, round: roundNow.current, ctrl };
    let started = false;
    try {
      const c = await api<Chat>(`/api/chats/${chat}`).catch(() => null);
      await followRun(
        chat,
        (ev) => {
          if (!started) {
            if (ev.type === "done") return;
            started = true;
            viaRun.current = true;
            stop.current = ctrl;
            setBusy(true);
            stick.current = true;
            artAuto.current = { opened: new Set(), closed: false };
            // (What the server kept of this turn's answer so far is left out: the events bring all of it again.)
            setMessages((now) => {
              const all: Shown[] = c?.messages || now;
              let cut = all.length;
              while (cut > 0 && all[cut - 1].role === "assistant") cut--;
              return [
                ...all.slice(0, cut),
                { role: "assistant", parts: [], model: r.model, at: r.since || Date.now(), live: true },
              ];
            });
          }
          onEvent(ev);
        },
        ctrl.signal,
        r.since,
      );
    } catch {
      /* the watching broke: the turn goes on, and is joined again below */
    }
    if (!started) {
      busyNow.current = false;
      following.current = null;
      // Nothing came, though the server said a turn runs (it wasn't there yet, or the asking failed): asked again a
      // few times, as long as it still says so. (Before, a join that found nothing was never tried again for that turn.)
      if (tries < 6)
        setTimeout(
          () => {
            const now = runNow.current;
            if (now && (now.state === "working" || now.state === "waiting") && !busyNow.current && id.current === chat)
              join(now, tries + 1);
          },
          1200 * (tries + 1),
        );
      return;
    }
    ended();
    if (!ctrl.signal.aborted)
      api<Chat>(`/api/chats/${chat}`)
        .then((now) => {
          if (!busyNow.current) setMessages(now.messages);
        })
        .catch(() => {});
  }
  const runKey = run && (run.state === "working" || run.state === "waiting") ? run.since || 1 : 0;
  useEffect(() => {
    if (!runKey || !loaded || !run) return;
    const f = following.current;
    if (!busyNow.current) join(run);
    // (The turn this page started itself: now it's known when it began.)
    else if (f && !f.since) f.since = run.since;
    // The chat is on another turn than the one still followed here (its stream died without ending, as when the
    // server started again in the middle and the loop went on): that one is let go of, and `ended` joins the new one.
    // Before, the page stayed "busy" on the dead stream for good, and took up no later turn until it was loaded again.
    else if (f && f.since !== run.since) drop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey, loaded]);
  /** Looks at the chat anew when this page follows no turn: joins the turn that runs, else shows what was saved. */
  async function catchUp() {
    const chat = id.current;
    if (!chat || busyNow.current) return;
    const [now, runs] = await Promise.all([
      api<Chat>(`/api/chats/${chat}`).catch(() => null),
      api<ChatRun[]>("/api/runs").catch(() => null),
    ]);
    if (busyNow.current || id.current !== chat) return;
    const r = Array.isArray(runs) ? runs.find((x) => x.chatId === chat) : undefined;
    if (r && (r.state === "working" || r.state === "waiting")) return void join(r);
    if (now?.messages?.length) setMessages(now.messages);
  }
  // "Show it" in the loop's strip found no step that waits here (loop/LoopPanel.tsx): the turn followed, if any, is
  // let go of and joined afresh from its start; else the chat is looked at anew.
  const caught = useRef(() => {});
  caught.current = () => {
    if (busyNow.current && following.current) drop();
    else void catchUp();
  };
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id.current) caught.current();
    };
    window.addEventListener(CATCH_UP, on);
    return () => window.removeEventListener(CATCH_UP, on);
  }, []);
  late.join = join;
  late.catchUp = catchUp;
  return { join, catchUp };
}
