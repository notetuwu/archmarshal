// A menu that opens up or down, whichever side has more room (as the model menu, src/ModelMenu/): its open
// state, its place and its keys. Used by the formatter menus (FormatStatus.tsx, FormatterKinds.tsx).
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKey, type RefObject } from "react";

/** The box of the nearest part around `el` that cuts off what leaves it (else the window). */
function clipOf(el: HTMLElement): { top: number; bottom: number; left: number; right: number } {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/auto|scroll|hidden|clip/.test(`${s.overflowX} ${s.overflowY}`)) {
      // (Inside its borders and scrollbars: what reaches past those makes it scroll sideways.)
      const r = p.getBoundingClientRect(),
        left = r.left + p.clientLeft,
        top = r.top + p.clientTop;
      return {
        top: Math.max(0, top),
        bottom: Math.min(innerHeight, top + p.clientHeight),
        left: Math.max(0, left),
        right: Math.min(innerWidth, left + p.clientWidth),
      };
    }
  }
  return { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
}

/** A menu's open state, its side (whichever has more room) and its keys: Escape and a click elsewhere close it, the
 *  arrows go from entry to entry. As the model menu (src/ModelMenu/). */
export function useMenu(wrap: RefObject<HTMLDivElement | null>, prefer: "up" | "down", fixed = false) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(prefer === "up");
  const byKey = useRef(false);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        wrap.current?.querySelector<HTMLElement>(":scope > button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open, wrap]);
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".menu");
      if (!menu) return;
      // (The room is what the nearest part that cuts off its content shows: Settings' scrolling body. A `fixed` menu,
      // the status bar's, which cuts off what leaves it, floats over the window instead, placed by hand.)
      const r = wrap.current!.getBoundingClientRect(),
        box = fixed ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth } : clipOf(wrap.current!);
      const above = r.top - box.top,
        below = box.bottom - r.bottom,
        fits = menu.offsetHeight + 16;
      const upward = prefer === "up" ? above >= fits || above > below : !(below >= fits || below > above);
      setUp(upward);
      menu.style.setProperty("--menu-room", `${Math.max(upward ? above - 8 : below - 8, 120)}px`);
      if (fixed) {
        menu.style.position = "fixed";
        menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = upward ? "auto" : `${r.bottom + 6}px`;
        menu.style.bottom = upward ? `${innerHeight - r.top + 6}px` : "auto";
        return;
      }
      const over = r.left + menu.offsetWidth - (box.right - 8);
      menu.style.setProperty(
        "--menu-left",
        over > 0 ? `${-Math.max(0, Math.min(over, r.left - box.left - 8))}px` : "0px",
      );
    };
    fit();
    // (Opened from the keyboard, the keyboard goes to the chosen entry, so Enter works at once; with the pointer, to
    // the menu itself, so the arrows work without a ring and a tooltip on an entry nobody pointed at.)
    const first = byKey.current
      ? wrap.current.querySelector<HTMLElement>(".menu .menu-item.on") ||
        wrap.current.querySelector<HTMLElement>(".menu .menu-item")
      : wrap.current.querySelector<HTMLElement>(".menu");
    first?.focus({ preventScroll: true });
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, wrap, prefer]);
  const keys = (e: ReactKey) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu .menu-item") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? items.length - 1
          : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  };
  /** The button's click (a click with no pointer, `detail` 0, came from Enter or Space). */
  const toggle = (e: { detail: number }) => {
    byKey.current = e.detail === 0;
    setOpen((o) => !o);
  };
  return { open, setOpen, up, keys, toggle };
}
