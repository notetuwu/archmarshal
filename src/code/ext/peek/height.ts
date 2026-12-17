// The peek's height: dragged at its bottom edge and kept for the next one.
import type { EditorView } from "@codemirror/view";
import type { Model } from "./model";

const KEY = "portal-peek-height";
const MIN_H = 120;
export function savedHeight(view: EditorView) {
  const n = Number(localStorage.getItem(KEY));
  return n >= MIN_H ? n : Math.round(view.defaultLineHeight * 15 + 40);
}

/** The height, dragged at the bottom edge (`dom`: the widget, `box`: what the keyboard goes back to). */
export function dragHeight(e: React.PointerEvent<HTMLDivElement>, m: Model, dom: HTMLElement, box: HTMLElement | null) {
  if (e.button !== 0) return;
  e.preventDefault();
  const grip = e.currentTarget,
    y0 = e.clientY,
    h0 = m.height,
    max = Math.max(MIN_H, m.view.scrollDOM.clientHeight - 20);
  grip.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent) => {
    m.height = Math.round(Math.min(max, Math.max(MIN_H, h0 + ev.clientY - y0)));
    dom.style.height = `${m.height}px`;
    m.view.requestMeasure();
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
    box?.focus({ preventScroll: true });
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", up);
  grip.addEventListener("pointercancel", up);
}
