// What a conversation's turn is sent with (the talking model, its manner, how much it keeps in mind), the model on this
// computer kept warm while nobody talks, and what was said by push to talk (or `talk:heard`, for a test) sent.
import { useEffect, useRef } from "react";
import { post } from "../../api";
import { noWords, talkLog } from "../listen";
import type { TalkActs } from "./acts";
import type { TalkCore } from "./core";
import type { TalkPrefs } from "./prefs";
import { mannerTurn } from "./presets";
import type { News } from "./types";

export function useTurn(
  c: TalkCore,
  a: TalkActs,
  {
    on,
    active,
    busy,
    chatId,
    talker,
    agent,
    model,
    p,
  }: {
    on: boolean;
    active: boolean;
    busy: boolean;
    chatId: string | null;
    talker: string;
    agent: boolean;
    model: string;
    p: TalkPrefs;
  },
) {
  const { now } = c;
  const { deliver } = a;
  /** The part of a message's body that makes it a turn of the conversation. */
  const turn = (n?: News) => {
    const m = mannerTurn(p);
    return {
      model: talker,
      tools: agent,
      research: false,
      talk: {
        work: model,
        think: p.think,
        replies: p.replies,
        ...(p.keeps ? { most: p.keeps * 1000 } : {}),
        ...(n ? { news: n.taskId } : {}),
        ...(m ? { manner: m } : {}),
      },
    };
  };
  // While nobody talks, a model on this computer reads the conversation in already, so the next answer needn't wait for
  // it (server/chat/, readAhead: it does nothing when it's read, or anything else needs the model).
  const warm = useRef(() => {});
  warm.current = () => {
    if (!now.current.busy && talker) void post("/api/talk/warm", { chatId, ...turn() }).catch(() => {});
  };
  useEffect(() => {
    if (!on || !active || busy) return;
    warm.current();
    const every = window.setInterval(() => warm.current(), 8000);
    return () => window.clearInterval(every);
  }, [on, active, busy, chatId, talker, agent]);
  /** What was said by push to talk (voice/Voice.tsx), or `talk:heard` for a test: sent as the person's message. */
  const heard = (text: string) => {
    talkLog("heard", `${text}${noWords(text) ? " (no words: dropped)" : ""}`);
    if (!noWords(text)) void deliver(text);
  };
  useEffect(() => {
    if (!on) return;
    const h = (e: Event) => {
      const t = (e as CustomEvent<{ chatId?: string; text: string }>).detail;
      if (t?.text && (!t.chatId || t.chatId === now.current.chatId)) heard(t.text);
    };
    window.addEventListener("talk:heard", h);
    return () => window.removeEventListener("talk:heard", h);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { turn, heard };
}
