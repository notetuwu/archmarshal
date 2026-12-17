// The question box's own behaviour: the models to pick from (loaded once), the keyboard into it when it opens and
// the box brought into sight, the editor told when its height changes, the field growing with what's typed, the
// log following the answer, and the log's height dragged at the line under it (and kept).
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ModelList } from "../../../../shared/types";
import { loadModels, modelsNow } from "../inlineAsk-store";
import { KEY, MIN_H, friendly } from "./helpers";
import type { AskModel } from "./model";

export function useAskBox(
  m: AskModel,
  dom: HTMLElement,
  box: RefObject<HTMLDivElement | null>,
  field: RefObject<HTMLTextAreaElement | null>,
  log: RefObject<HTMLDivElement | null>,
) {
  const [models, setModels] = useState<ModelList | null>(modelsNow());
  const [unread, setUnread] = useState("");
  useEffect(() => {
    let here = true;
    loadModels().then(
      (l) => {
        if (here) {
          setModels(l);
          setUnread("");
        }
      },
      (e) => {
        if (here) setUnread(friendly(e));
      },
    );
    return () => {
      here = false;
    };
  }, []);

  // The keyboard comes here when it opens (and when asked again); the box is brought into sight once.
  useEffect(() => {
    if (m.focus) {
      m.focus = false;
      (field.current && !field.current.disabled ? field.current : box.current)?.focus({ preventScroll: true });
    }
    if (m.shown) return;
    m.shown = true;
    const view = m.view;
    view.requestMeasure({
      read: () => ({
        b: dom.getBoundingClientRect(),
        port: view.scrollDOM.getBoundingClientRect(),
        line: view.defaultLineHeight,
      }),
      write: ({ b, port, line }) => {
        const below = b.bottom - port.bottom + 8,
          room = b.top - port.top - line * 2;
        if (below > 0 && room > 0) view.scrollDOM.scrollTop += Math.min(below, room);
      },
    });
  });
  // The editor measures the box again whenever its height changes (an answer growing).
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      m.lastHeight = dom.offsetHeight;
      if (m.view.dom.isConnected) m.view.requestMeasure();
    });
    ro.observe(dom);
    return () => ro.disconnect();
  }, [m, dom]);
  // The field grows with what's typed, from one line to 200px.
  useLayoutEffect(() => {
    const t = field.current;
    if (!t) return;
    t.style.height = "0px";
    t.style.height = `${Math.min(200, Math.max(26, t.scrollHeight))}px`;
  }, [m.draft]);
  // The log follows the answer as it grows, unless it was scrolled up to read.
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  // The log's height, dragged at the line under it.
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget,
      y0 = e.clientY,
      h0 = log.current?.offsetHeight || m.height,
      max = Math.max(MIN_H, m.view.scrollDOM.clientHeight - 140);
    grip.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      m.height = Math.round(Math.min(max, Math.max(MIN_H, h0 + ev.clientY - y0)));
      box.current?.style.setProperty("--cs-ask-h", `${m.height}px`);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      try {
        localStorage.setItem(KEY, String(m.height));
      } catch {
        /* storage blocked */
      }
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };
  return { models, unread, stick, drag };
}
