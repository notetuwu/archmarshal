// How full the model's context is (the ring in the message box, and the phone's top bar), summarizing the older
// messages now, and the chat's helpers (code mode's Task tool) for their pill and map.
import { useEffect, useMemo, useRef } from "react";
import type { ContextUse } from "../../shared/types";
import { post } from "../api";
import { helpersOf, useHelperMap } from "../code/Helpers";
import type { C6 } from "./ctx";

export function useRing(c: C6) {
  const { t, setFileNote, squeezing, id, busy, busyNow, setSqueezing, model, code, setCodeContext } = c;
  const { setContext, setMessages, messages, codeContext, context, onRing, hidden } = c;
  /** Summarizes the older messages now, instead of when the context is full. In code mode the conversation is the
   *  harness's, which does it itself (`keep`: what the summary should hold on to). Why it couldn't is said in
   *  the message box. */
  async function squeeze(keep = "") {
    const say = setFileNote;
    if (squeezing) return;
    if (!id.current) return say(t("compact.nothing"));
    if (busy || busyNow.current) return say(t("compact.busy"));
    setSqueezing(true);
    setFileNote("");
    try {
      const r = await post<{ done: boolean; summary: string; context: ContextUse | null }>(
        `/api/chats/${id.current}/compact`,
        { model, ...(code.on ? { code: true, keep } : {}) },
      );
      if (r.context?.harness) setCodeContext(r.context);
      else if (r.context) setContext(r.context);
      if (r.done)
        setMessages((all) =>
          all.at(-1)?.role === "assistant"
            ? [
                ...all.slice(0, -1),
                { ...all.at(-1)!, parts: [...(all.at(-1)!.parts || []), { type: "summary", text: r.summary }] },
              ]
            : all,
        );
      else say(t("compact.nothing"));
    } catch (e) {
      say(t("compact.error", { error: (e as Error).message }));
    }
    setSqueezing(false);
  }
  /** The chat's helpers (code mode's Task tool), for the pill in the message box and the map it opens. */
  const helpers = useMemo(() => helpersOf(messages), [messages]);
  /** Their map: opened from the pill, or at one helper from its card in an answer. */
  const helperMap = useHelperMap(helpers);
  /** The ring shows Claude Code's own count while Code is on, the estimate otherwise. */
  const ring = code.on ? codeContext : context;
  const squeezeNow = useRef(squeeze);
  squeezeNow.current = squeeze;
  useEffect(() => {
    if (onRing && !hidden) onRing({ context: ring, squeezing, compact: () => void squeezeNow.current() });
  }, [onRing, hidden, ring, squeezing]);
  return { squeeze, helpers, helperMap, ring };
}
