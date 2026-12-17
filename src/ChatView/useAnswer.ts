// The answer being written: what each event of the turn does to it, and what's done when the turn is through.
import { useState } from "react";
import type { ChatEvent, GoPlace } from "../../shared/types";
import { leaving } from "../appViews";
import { settingFromChat } from "../ownSettings";
import { whenSaid } from "../voice/Talk";
import type { C4 } from "./ctx";
import type { Late } from "./late";
import type { Shown } from "./types";

export function useAnswer(c: C4, late: Late) {
  const { setMessages, title, id, onChat, talkNow, inSightNow, code, talk, setCodeContext, setContext } = c;
  const { onModel, stop, busyNow, following, setBusy, onChanged, letGo, runNow } = c;
  /** Changes the answer being written (always the last message). */
  const edit = (fn: (m: Shown) => Shown) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);
  const addDelta = (type: "text" | "thinking", delta: string) =>
    edit((m) => {
      const parts = [...(m.parts || [])],
        last = parts[parts.length - 1];
      if (last?.type === type) parts[parts.length - 1] = { ...last, text: last.text + delta };
      else parts.push({ type, text: delta });
      return { ...m, parts };
    });

  /** Counts the answers finished here: the usage warning in the message box is asked for again after each. */
  const [answered, setAnswered] = useState(0);
  /** One line of the answer as it comes: into the answer being written. */
  function onEvent(ev: ChatEvent) {
    if (ev.type === "chat") {
      title.current = ev.title || title.current;
      if (!id.current) {
        id.current = ev.id;
        onChat(ev.id);
      }
    } else if (ev.type === "text" || ev.type === "thinking") addDelta(ev.type, ev.delta);
    else if (ev.type === "notice") addDelta("text", `> ${ev.text}\n\n`);
    // The person asked this chat to take them somewhere (server/own/chats/, go_to; an app's tool that shows its page):
    // the frame goes there (App/useGoTo.ts), unless they've gone elsewhere meanwhile. The conversation they talk with follows
    // them out of sight (the island), so it takes them places from there too.
    // (Where they were is kept first: "go back" goes there, appViews.ts.)
    else if (ev.type === "go") {
      // (In a conversation it has said where it's going before the view changes.)
      const to = ev.to,
        goNow = () => {
          leaving();
          window.dispatchEvent(new CustomEvent<GoPlace>("archmarshal-go", { detail: to }));
        };
      if (talkNow.current?.leads) void whenSaid().then(goNow);
      else if (inSightNow.current) goNow();
    } else if (ev.type === "tool" || ev.type === "research" || ev.type === "code")
      edit((m) => {
        const parts = [...(m.parts || [])],
          at = parts.findIndex((p) => p.type === ev.type && p.id === ev.part.id);
        if (at >= 0) parts[at] = ev.part;
        else parts.push(ev.part);
        return { ...m, parts };
      });
    else if (ev.type === "rate") {
      code.rate(ev.tokS, ev.doing, ev.slow);
      if (!code.on || talk.on) edit((m) => (m?.role === "assistant" && m.live ? { ...m, says: ev.doing } : m));
    }
    // A message of theirs that was waiting is picked up here: it shows at this place in the answer.
    else if (ev.type === "queued")
      edit((m) =>
        (m.parts || []).some((p) => p.type === "queued" && p.id === ev.id)
          ? m
          : {
              ...m,
              parts: [
                ...(m.parts || []),
                { type: "queued", id: ev.id, text: ev.text, ...(ev.images ? { images: ev.images } : {}) },
              ],
            },
      );
    else if (ev.type === "summary")
      edit((m) => ({ ...m, parts: [...(m.parts || []), { type: "summary", text: ev.text }] }));
    else if (ev.type === "context" || ev.type === "done") {
      if (ev.context?.harness) setCodeContext(ev.context);
      else if (ev.context) setContext(ev.context);
    } else if (ev.type === "error") edit((m) => ({ ...m, error: ev.error }));
    // (A setting the person allowed a chat to change, server/own/settings/: carried out in this page.)
    else if (ev.type === "setting") settingFromChat(ev, onModel);
  }
  /** The turn is through (or was stopped): nothing is being written any more. */
  function ended() {
    edit((m) =>
      m?.role !== "assistant"
        ? m
        : {
            ...m,
            live: false,
            parts: (m.parts || []).map((p) =>
              (p.type === "tool" || p.type === "research") && (p.status === "running" || p.status === "asking")
                ? { ...p, status: "error", note: "Stopped" }
                : p.type === "code" && (p.status === "running" || p.status === "asking")
                  ? { ...p, status: "error", note: "Stopped" }
                  : p,
            ),
          },
    );
    stop.current = null;
    busyNow.current = false;
    following.current = null;
    setBusy(false);
    setAnswered((n) => n + 1);
    onChanged();
    // The chat may be at work again already (a queued message became the next turn, "send now", a message from
    // another chat): that turn is joined.
    const anew = letGo.current;
    letGo.current = false;
    setTimeout(
      () => {
        const r = runNow.current;
        if (r && (r.state === "working" || r.state === "waiting") && !busyNow.current) void late.join(r);
        else if (anew) void late.catchUp();
      },
      anew ? 150 : 700,
    );
  }
  late.onEvent = onEvent;
  late.ended = ended;
  return { edit, addDelta, answered, onEvent, ended };
}
