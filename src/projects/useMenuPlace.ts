// Where a menu of a project's chats floats (ChatMenu.tsx): under its button, or over it when there's more room there,
// inside the window whatever its size; and when it closes by itself (a click elsewhere, the window left or resized).
import { useEffect, useLayoutEffect, type RefObject } from "react";

/** Places the menu `el` by its `anchor` and closes it (`close`, a ref so it's always the latest) when the person goes
 *  elsewhere. `right`: its right edge lines up with the button's. */
export function useMenuPlace(
  el: RefObject<HTMLDivElement | null>,
  anchor: HTMLElement,
  right: boolean | undefined,
  close: RefObject<() => void>,
) {
  useEffect(() => {
    const away = (ev: Event) => {
      const t = ev.target as Node;
      if (!el.current?.contains(t) && !anchor.contains(t)) close.current();
    };
    const gone = () => close.current();
    document.addEventListener("mousedown", away, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [anchor]);
  // Under the button (or over it, when there's more room there), inside the window whatever its size.
  useLayoutEffect(() => {
    const m = el.current;
    if (!m) return;
    const r = anchor.getBoundingClientRect(),
      w = m.offsetWidth,
      below = window.innerHeight - r.bottom,
      upward = below < 220 && r.top > below;
    const room = Math.max(upward ? r.top - 14 : below - 14, 140);
    m.style.setProperty("--menu-room", `${room}px`);
    const x = Math.max(6, Math.min(right ? r.right - w : r.left, window.innerWidth - w - 6));
    m.style.left = `${x}px`;
    if (upward) {
      m.style.top = "";
      m.style.bottom = `${window.innerHeight - r.top + 6}px`;
    } else m.style.top = `${r.bottom + 6}px`;
    m.style.visibility = "visible";
    (m.querySelector<HTMLElement>(".menu-find") || m).focus({ preventScroll: true });
  }, [anchor, right]);
}
