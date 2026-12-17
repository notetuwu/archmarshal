// The Source control tab's menus (the ⋯ menus, a commit's right-click menu, the branch picker): the kit's .menu,
// floating over the page at a place (the tree's .cs-ctx look), so a narrow side bar never cuts it. It closes on a
// click elsewhere, Escape, or when the window loses the pointer; the arrows move between its entries.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";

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
  children,
}: {
  at: Place;
  onClose: () => void;
  className?: string;
  label: string;
  children: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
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
    // (Only now: a hidden menu can't take the keyboard, so autoFocus alone doesn't do it.)
    (m.querySelector<HTMLElement>("input") || m.querySelector<HTMLElement>(".menu-item:not(:disabled)"))?.focus({
      preventScroll: true,
    });
  }, [at.x, at.y, at.right]);
  return createPortal(
    <div
      ref={el}
      className={`menu cs-ctx gt-pop ${className}`}
      role="menu"
      aria-label={label}
      style={{ left: at.x, top: at.y, visibility: "hidden" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}

/** One entry of a menu: an icon, the words, keys or a note at the right; its tooltip says what it does. */
export function Item({
  icon: Icon,
  label,
  hint,
  title,
  disabled,
  onClick,
}: {
  icon?: LucideIcon;
  label: ReactNode;
  hint?: ReactNode;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="menu-item" disabled={disabled} title={title} onClick={onClick}>
      {Icon ? <Icon /> : <span className="gt-noico" />}
      <span className="grow">{label}</span>
      {hint != null && hint !== "" && <span className="cap">{hint}</span>}
    </button>
  );
}
