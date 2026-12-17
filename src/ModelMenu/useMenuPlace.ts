// Where the model menu opens: it closes on a click elsewhere or Escape, and opens to whichever side has more room.
import { type RefObject, useEffect, useLayoutEffect } from "react";

export function useMenuPlace(
  open: boolean,
  setOpen: (open: boolean) => void,
  wrap: RefObject<HTMLDivElement | null>,
  setUp: (up: boolean) => void,
) {
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  // Whichever side has more room, and the room it has: the menu never leaves the window, its list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current!.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      const r = wrap.current!.getBoundingClientRect();
      const upward = r.top > window.innerHeight - r.bottom;
      setUp(upward);
      const room = Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120);
      menu.style.setProperty("--menu-room", `${room}px`);
      const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
      menu.style.setProperty("--menu-left", over > 0 ? `${-over}px` : "0px");
    };
    fit();
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);
}
