// The conversation (voice/Talk.tsx) while its chat is out of sight: whether the talk island shows, the element its
// level is drawn on, and how a conversation ended shown for a while.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { conversationNow as shownNow, onTalkLevel, useConversation } from "../voice/Talk";
import { talkOnScreen } from "./notices";

export function useTalkOut() {
  const conv = useConversation(),
    c = conv.now;
  const [out, setOut] = useState(false);
  // (Whether its chat is on screen is known once the page shows what it shows now, and looked at again now and then.
  // Back in sight it goes at once; out of sight it comes after a moment, so a chat that's just getting its id, or a
  // view that's changing, doesn't make it flicker.)
  const outSoon = useRef(0);
  const look = () => {
    const o = !!shownNow() && !talkOnScreen(shownNow()!.chatId);
    if (!o) {
      window.clearTimeout(outSoon.current);
      outSoon.current = 0;
      setOut(false);
    } else if (!outSoon.current)
      outSoon.current = window.setTimeout(() => {
        outSoon.current = 0;
        const s = shownNow();
        setOut(!!s && !talkOnScreen(s.chatId));
      }, 350);
  };
  useLayoutEffect(look);
  useEffect(() => {
    if (!c) return;
    const t = window.setInterval(look, 700);
    return () => window.clearInterval(t);
  }, [c?.chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(outSoon.current), []);
  const talkEl = useRef<HTMLDivElement>(null);
  useEffect(() => onTalkLevel((v) => talkEl.current?.style.setProperty("--level", v.toFixed(3))), []);
  // How a conversation ended, for a while.
  useEffect(() => {
    if (!conv.ended) return;
    const t = window.setTimeout(conv.seen, Math.max(0, conv.ended.at + 10_000 - Date.now()));
    return () => window.clearTimeout(t);
  }, [conv.ended?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  return { conv, c, out, talkEl };
}
