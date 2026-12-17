// The phone's page by touch (phone/Phone.tsx): the drawer that follows the finger, a sheet that's
// pulled down to close, and the top bar that steps aside while the person scrolls down.
import { useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

/** Started from the home screen, iOS 26 gives the page the screen less the status bar's height, and draws nothing in
 *  the band left at the bottom (measured on an iPhone: 812 of 874, the status bar 62). Then the page's own room for the
 *  home bar goes (`html.short-screen`): the band is that room already. */
export function useShortScreen() {
  useEffect(() => {
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;left:0;top:0;width:1px;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top)";
    document.body.appendChild(probe);
    const look = () => {
      const top = parseFloat(getComputedStyle(probe).paddingTop) || 0,
        short = screen.height - innerHeight;
      document.documentElement.classList.toggle("short-screen", top > 0 && short > 20 && Math.abs(short - top) < 4);
    };
    look();
    addEventListener("resize", look);
    addEventListener("orientationchange", look);
    return () => {
      removeEventListener("resize", look);
      removeEventListener("orientationchange", look);
      probe.remove();
      document.documentElement.classList.remove("short-screen");
    };
  }, []);
}

/** Does something under the finger scroll sideways itself (a code block, a row of tabs)? Then it keeps the swipe. */
function scrollsSideways(n: Element | null, stop: Element): boolean {
  for (; n && n !== stop; n = n.parentElement) {
    const s = getComputedStyle(n);
    if ((s.overflowX === "auto" || s.overflowX === "scroll") && n.scrollWidth > n.clientWidth + 2) return true;
  }
  return false;
}

/** A swipe to the right opens the drawer, one to the left closes it; the page follows the finger and lets go to
 *  the nearer side, or the side it was flicked to. */
export function useDrawerSwipe(root: RefObject<HTMLElement | null>, open: boolean, setOpen: (o: boolean) => void) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let x0 = 0,
      y0 = 0,
      t0 = 0,
      dx = 0,
      w = 0,
      mode: "" | "drag" | "no" = "";
    const start = (e: TouchEvent) => {
      mode = "";
      if (e.touches.length !== 1 || document.querySelector(".ph-sheet-wrap, dialog[open], .menu")) {
        mode = "no";
        return;
      }
      const p = e.touches[0];
      x0 = p.clientX;
      y0 = p.clientY;
      t0 = performance.now();
      dx = 0;
      w = Math.min(innerWidth * 0.84, 340);
      if (!open && scrollsSideways(e.target as Element, el)) mode = "no";
    };
    const move = (e: TouchEvent) => {
      if (mode === "no") return;
      const p = e.touches[0],
        mx = p.clientX - x0,
        my = p.clientY - y0;
      if (mode === "") {
        if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
        if (Math.abs(mx) > Math.abs(my) * 1.3 && (open ? mx < 0 : mx > 0)) {
          mode = "drag";
          el.classList.add("dragging");
          (document.activeElement as HTMLElement | null)?.blur?.();
        } else {
          mode = "no";
          return;
        }
      }
      e.preventDefault();
      dx = mx;
      const at = Math.max(0, Math.min(w, (open ? w : 0) + dx));
      el.style.setProperty("--drag", `${at}px`);
      el.style.setProperty("--p", String(at / w));
    };
    const end = () => {
      if (mode === "drag") {
        const v = dx / Math.max(1, performance.now() - t0),
          at = (open ? w : 0) + dx;
        const next = Math.abs(v) > 0.35 ? v > 0 : at > w / 2;
        // (The new state first, then the drag let go: the page glides on from where the finger left it.)
        flushSync(() => setOpen(next));
        el.classList.remove("dragging");
        el.style.removeProperty("--drag");
        el.style.removeProperty("--p");
      }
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
  }, [root, open, setOpen]);
}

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

/** The top bar steps aside while the person scrolls the chat down, and comes back when they scroll up or reach the
 *  top. Only for their own scrolling: a chat that follows a growing answer keeps it. */
export function useBarHides(main: RefObject<HTMLElement | null>, reset: unknown): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
  }, [reset]);
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    let last = 0,
      touched = 0;
    const touch = () => {
      touched = performance.now();
    };
    const scroll = (e: Event) => {
      const t = e.target as HTMLElement;
      if (!t.classList?.contains("chat-log")) return;
      const y = t.scrollTop;
      if (y < 40) setHidden(false);
      else if (performance.now() - touched < 1500) {
        if (y > last + 8) setHidden(true);
        else if (y < last - 8) setHidden(false);
      }
      last = y;
    };
    el.addEventListener("touchmove", touch, { passive: true });
    el.addEventListener("touchend", touch, { passive: true });
    el.addEventListener("scroll", scroll, true);
    return () => {
      el.removeEventListener("touchmove", touch);
      el.removeEventListener("touchend", touch);
      el.removeEventListener("scroll", scroll, true);
    };
  }, [main]);
  return hidden;
}
