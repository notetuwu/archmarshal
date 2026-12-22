// The box of a menu that floats over the page at a place, whatever is under it (a narrow side bar never cuts it, nor a
// dialog covers it), kept inside the window. It closes on a click elsewhere, Escape, or when the window loses the
// pointer; the arrows move between its entries.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTopLayer } from "./layer";
import { PageItems } from "./PageItems";

/** Where a menu opens: under (or beside) a button, or at the pointer. */
export type Place = { x: number; y: number; right?: boolean };
export const under = (el: Element, right = false): Place => {
  const r = el.getBoundingClientRect();
  return right ? { x: r.right, y: r.bottom + 4, right: true } : { x: r.left, y: r.bottom + 4 };
};

export function Pop({
  at,
  onClose,
  className = "",
  label,
  still,
  page,
  children,
}: {
  at: Place;
  onClose: () => void;
  className?: string;
  label: string;
  /** The keyboard stays where it is until the arrows are used. */ still?: boolean;
  /** A right-click opened it: it ends with Refresh and Inspect. */ page?: boolean;
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useTopLayer(el);
  useEffect(() => {
    const away = (ev: Event) => {
      if (!el.current?.contains(ev.target as Node)) close.current();
    };
    const keys = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        ev.preventDefault();
        close.current();
        return;
      }
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      const items = [...(el.current?.querySelectorAll<HTMLElement>(".menu-item:not(:disabled)") || [])];
      if (!items.length) return;
      ev.preventDefault();
      ev.stopPropagation();
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[
        (i < 0
          ? ev.key === "ArrowDown"
            ? 0
            : items.length - 1
          : i + (ev.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
      ].focus();
    };
    const gone = () => close.current();
    document.addEventListener("mousedown", away, true);
    document.addEventListener("keydown", keys, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      document.removeEventListener("keydown", keys, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, []);
  // Inside the window, whatever its size: moved left or up when it would leave it.
  useLayoutEffect(() => {
    const m = el.current;
    if (!m) return;
    const w = m.offsetWidth,
      h = m.offsetHeight;
    let x = at.right ? at.x - w : at.x,
      y = at.y;
    x = Math.max(6, Math.min(x, window.innerWidth - w - 6));
    if (y + h > window.innerHeight - 6) y = Math.max(6, window.innerHeight - h - 6);
    m.style.left = `${x}px`;
    m.style.top = `${y}px`;
    m.style.visibility = "visible";
    if (still) return;
    // (Only now: a hidden menu can't take the keyboard, so autoFocus alone doesn't do it.)
    (m.querySelector<HTMLElement>("input") || m.querySelector<HTMLElement>(".menu-item:not(:disabled)"))?.focus({
      preventScroll: true,
    });
  }, [at.x, at.y, at.right, still]);
  return createPortal(
    <div
      ref={el}
      className={`menu cs-ctx ctx-pop ${className}`}
      role="menu"
      aria-label={label}
      style={{ left: at.x, top: at.y, visibility: "hidden" }}
      onContextMenu={(e) => e.preventDefault()}
      // (What's selected on the page stays selected.)
      onMouseDown={(e) => still && e.preventDefault()}
    >
      {children}
      {page && <PageItems close={onClose} />}
    </div>,
    document.body,
  );
}
