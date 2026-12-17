// The open model menu of ModelPick: closed by a click outside it or Escape, and opened up or down, wherever there's
// more room (its list then shrinks to that room and scrolls inside).
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

export function useModelMenu(open: boolean, setOpen: (open: boolean) => void, wrap: RefObject<HTMLDivElement | null>) {
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  // Whichever side has more room, and the room it has: the menu's list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current!.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      const r = wrap.current!.getBoundingClientRect(),
        box = (wrap.current!.closest(".set-body") || document.documentElement).getBoundingClientRect();
      const above = r.top - box.top,
        below = box.bottom - r.bottom,
        upward = above > below;
      setUp(upward);
      menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
    };
    fit();
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
    // (The settings scrolling under the open menu changes the room too.)
    const body = wrap.current.closest(".set-body");
    window.addEventListener("resize", fit);
    body?.addEventListener("scroll", fit, { passive: true });
    return () => {
      window.removeEventListener("resize", fit);
      body?.removeEventListener("scroll", fit);
    };
  }, [open]);
  return up;
}
