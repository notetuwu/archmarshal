// A sheet from below on the phone's page, pulled down to close (phone/Meter.tsx, phone/Sheet.tsx).
import { useEffect, useRef, type RefObject } from "react";

/** A sheet from below is pulled down to close (from anywhere on it while its content is at the top); let go early,
 *  it springs back. What's under it never scrolls meanwhile. */
export function useSheetPull(
  sheet: RefObject<HTMLElement | null>,
  body: RefObject<HTMLElement | null>,
  close: () => void,
) {
  // (The page draws itself again while the finger moves: the pull lives on through that.)
  const closing = useRef(close);
  closing.current = close;
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    let y0 = 0,
      t0 = 0,
      dy = 0,
      mode: "" | "drag" | "no" = "";
    const start = (e: TouchEvent) => {
      mode = "";
      dy = 0;
      const inBody = body.current?.contains(e.target as Node);
      if (inBody && (body.current?.scrollTop || 0) > 0) {
        mode = "no";
        return;
      }
      y0 = e.touches[0].clientY;
      t0 = performance.now();
    };
    const move = (e: TouchEvent) => {
      if (mode === "no") return;
      const my = e.touches[0].clientY - y0;
      if (mode === "") {
        if (Math.abs(my) < 6) return;
        if (my > 0) mode = "drag";
        else {
          mode = "no";
          return;
        }
      }
      e.preventDefault();
      dy = Math.max(0, my);
      el.style.transition = "none";
      el.style.transform = `translateY(${dy}px)`;
    };
    const end = () => {
      if (mode !== "drag") {
        mode = "";
        return;
      }
      const v = dy / Math.max(1, performance.now() - t0);
      el.style.transition = "transform .22s cubic-bezier(.2, .8, .2, 1)";
      if (dy > 110 || v > 0.5) {
        el.style.transform = "translateY(110%)";
        el.parentElement?.classList.add("closing");
        setTimeout(() => closing.current(), 200);
      } else el.style.transform = "";
      mode = "";
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [sheet, body]);
}
