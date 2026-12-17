// Where the games window sits: dragged by its top, and kept in this browser for next time.
import { useState, type RefObject } from "react";
import { SPOT } from "./shelf";

export function useWindowSpot(win: RefObject<HTMLElement | null>) {
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(SPOT) || "null");
    } catch {
      return null;
    }
  });
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button") || e.button !== 0 || !win.current) return;
    const head = e.currentTarget,
      r = win.current.getBoundingClientRect(),
      dx = e.clientX - r.left,
      dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    let at = { left: r.left, top: r.top };
    const move = (m: PointerEvent) => {
      at = {
        left: Math.max(8, Math.min(innerWidth - r.width - 8, m.clientX - dx)),
        top: Math.max(8, Math.min(innerHeight - 40, m.clientY - dy)),
      };
      setSpot(at);
    };
    const done = () => {
      head.removeEventListener("pointermove", move);
      head.removeEventListener("pointerup", done);
      head.removeEventListener("pointercancel", done);
      localStorage.setItem(SPOT, JSON.stringify(at));
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", done);
    head.addEventListener("pointercancel", done);
  };
  return { spot, drag };
}
