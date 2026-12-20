// What the chat does by itself as it's drawn: reading a saved chat, the keyboard into the box when it shows, what
// it's about following what's asked of it, the box's height, and the log following the answer down.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { Chat, ContextUse } from "../../shared/types";
import { api } from "../api";
import { setLoop } from "../loop/loop";
import type { C1 } from "./ctx";
import type { Late } from "./late";

export function useChatEffects(c: C1, late: Late) {
  const { chatId, model, title, setMessages, setContext, setCodeContext, setFocus, setOfProject } = c;
  const { setQuietChat, setLoaded, stop, hidden, box, ask, side, text, log, stick, messages } = c;
  // Opened on a saved chat: its messages. (A new chat gets its id while its first answer streams; nothing to load.)
  useEffect(() => {
    if (chatId)
      api<Chat & { context?: ContextUse }>(`/api/chats/${chatId}?model=${encodeURIComponent(model)}`)
        .then((c) => {
          title.current = c.title || "";
          setMessages(c.messages);
          setContext(c.context || null);
          setCodeContext(c.code?.context || null);
          setFocus(c.focus || null);
          late.code.adopt(c.code);
          setOfProject(c.project || "");
          setLoop(chatId, c.loop);
          setQuietChat(!!c.quiet);
          setLoaded(true);
        })
        .catch(() => setLoaded(true));
    return () => stop.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!hidden) box.current?.focus();
  }, [hidden]);
  /** (Whether this chat is in sight: only then does its going somewhere move the page, see onEvent.) */
  const inSightNow = useRef(!hidden);
  inSightNow.current = !hidden;
  const asked = useRef(ask?.n || 0);
  useEffect(() => {
    if (ask && ask.n !== asked.current) {
      asked.current = ask.n;
      setFocus(ask.focus);
    }
  }, [ask]);
  // (Beside Mail: what it's about follows the email that's open, in the same conversation.)
  const sideFocus = side ? JSON.stringify([side.focus?.label, side.focus?.value]) : "";
  const sideFocusWas = useRef(sideFocus);
  useEffect(() => {
    if (side && sideFocus !== sideFocusWas.current) {
      sideFocusWas.current = sideFocus;
      setFocus(side.focus);
    }
  }, [sideFocus]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = useRef(0),
    toolsOnce = useRef(false);
  useEffect(() => {
    const say = side?.say;
    if (!say || say.n === said.current || !model) return;
    said.current = say.n;
    toolsOnce.current = true;
    void late.send(say.text, []);
  }, [side?.say?.n, model]); // eslint-disable-line react-hooks/exhaustive-deps
  // The box grows with what's typed, up to its limit.
  const fitBox = useCallback(() => {
    const el = box.current;
    if (el?.clientWidth) {
      el.style.height = "26px";
      el.style.height = `${Math.min(200, el.scrollHeight)}px`;
    }
  }, []);
  useLayoutEffect(fitBox, [fitBox, text, hidden]);
  // (And when it comes into sight or gets another width: a project's chat is drawn before its column is on the page,
  // where there's nothing to measure.)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = 0;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fitBox();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitBox]);
  /** Jumps the log to its end, marking the jump as the log's own (so onScroll doesn't read it as their scrolling up).
   *  (content-visibility on the messages above can still change scrollHeight after the jump, so it's kept at the end
   *  over the next frames.) */
  const toEnd = useCallback(() => {
    const el = log.current;
    if (!el || !stick.current) return;
    el.scrollTop = el.scrollHeight;
    el.dataset.archSelf = String(el.scrollTop);
    let n = 4;
    const hold = () => {
      if (!stick.current || --n < 0) return;
      el.scrollTop = el.scrollHeight;
      el.dataset.archSelf = String(el.scrollTop);
      requestAnimationFrame(hold);
    };
    requestAnimationFrame(hold);
  }, []);
  // The log follows the answer as it grows, unless they scrolled up to read.
  useLayoutEffect(() => {
    if (log.current) toEnd();
  }, [messages, toEnd]);
  return { inSightNow, said, toolsOnce, fitBox, toEnd };
}
