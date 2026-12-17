// How the text and its preview share a tab (a picture or reading text beside its text), dragged and remembered.
import { useState } from "react";

/** How the text and its preview share a tab: the text's share of the room, and whether the preview is under the text
 *  (else beside it). The same for every file, and remembered. */
const SIDE_KEY = "code-side-split";
export function useSideSplit() {
  const [at, setAt] = useState<{ share: number; below: boolean }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SIDE_KEY) || "null");
      if (v && typeof v.share === "number") return { share: Math.max(0.15, Math.min(0.85, v.share)), below: !!v.below };
    } catch {
      /* as at first */
    }
    return { share: 0.5, below: false };
  });
  const [dragging, setDragging] = useState(false);
  const keep = (v: { share: number; below: boolean }) => {
    try {
      localStorage.setItem(SIDE_KEY, JSON.stringify(v));
    } catch {
      /* storage blocked */
    }
    return v;
  };
  /** The line between the two is dragged: the text gets the room up to the pointer. */
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const body = e.currentTarget.parentElement;
    if (!body || e.button !== 0) return;
    e.preventDefault();
    const line = e.currentTarget;
    line.setPointerCapture(e.pointerId);
    setDragging(true);
    const move = (ev: PointerEvent) => {
      const r = body.getBoundingClientRect();
      setAt((now) => ({
        ...now,
        share: Math.max(
          0.15,
          Math.min(0.85, now.below ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width),
        ),
      }));
    };
    const up = () => {
      line.removeEventListener("pointermove", move);
      line.removeEventListener("pointerup", up);
      line.removeEventListener("pointercancel", up);
      setDragging(false);
      setAt((now) => keep(now));
    };
    line.addEventListener("pointermove", move);
    line.addEventListener("pointerup", up);
    line.addEventListener("pointercancel", up);
  };
  return {
    ...at,
    dragging,
    drag,
    even: () => setAt((now) => keep({ ...now, share: 0.5 })),
    flip: () => setAt((now) => keep({ ...now, below: !now.below })),
  };
}
