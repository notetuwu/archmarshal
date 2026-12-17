// A small button of the message box with a menu of a few choices, each with its icon, its name and what it means: what
// the chat does, how much the model thinks, what it may do unasked. The button shows what's picked. It opens to whichever
// side has more room, and never leaves the window (styles: .cp-pick, .cp-mode-menu in kit/kit.css).
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";

export interface Choice<T extends string> {
  id: T;
  icon: LucideIcon;
  label: string;
  tip: string;
  /** Can't be picked now; why is its `tip`. */
  off?: boolean;
  /** A switch under the choices, on or off by itself. */
  extra?: boolean;
  on?: boolean;
}
interface Props<T extends string> {
  value: T;
  choices: Choice<T>[];
  onPick: (id: T) => void;
  head: string;
  headMore?: ReactNode;
  foot?: string;
  title: string;
  /** The icon alone (what's picked is in the tooltip). */
  small?: boolean;
  /** The menu's left edge at the button's, for buttons at the left of the box. */
  left?: boolean;
  className?: string;
  onOpen?: () => void;
}

export function PickMenu<T extends string>({
  value,
  choices,
  onPick,
  head,
  headMore,
  foot,
  title,
  small,
  left,
  className,
  onOpen,
}: Props<T>) {
  const [open, setOpen] = useState(false),
    [up, setUp] = useState(true);
  const wrap = useRef<HTMLDivElement>(null);
  const now = choices.find((c) => c.id === value) || choices[0],
    Icon = now.icon;
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [
          ...(wrap.current?.querySelectorAll<HTMLButtonElement>(".cp-mode-item:not([aria-disabled=true])") || []),
        ],
        at = items.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      e.stopPropagation();
      items[(at + (e.key === "ArrowDown" ? 1 : items.length - (at < 0 ? 0 : 1))) % items.length]?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", keys, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", keys, true);
    };
  }, [open]);
  // Which side has more room, and how much (the menu's cap); and back from the window's edges.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".cp-mode-menu");
      if (!menu) return;
      const r = wrap.current!.getBoundingClientRect(),
        upward = r.top > window.innerHeight - r.bottom;
      setUp(upward);
      menu.style.setProperty(
        "--menu-room",
        `${Math.max(upward ? r.top - 8 : window.innerHeight - r.bottom - 8, 120)}px`,
      );
      const over = left ? r.left + menu.offsetWidth - (window.innerWidth - 8) : 8 - (r.right - menu.offsetWidth);
      menu.style.setProperty("--menu-shift", `${Math.max(0, over)}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, left]);

  return (
    <div className="cp-pick-wrap" ref={wrap}>
      <button
        type="button"
        className={`cp-tool cp-mode cp-pick${small ? " small" : ""}${open ? " open" : ""}${className ? ` ${className}` : ""}`}
        data-mode={value}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${head}: ${now.label}`}
        title={title}
        onClick={() =>
          setOpen((o) => {
            if (!o) onOpen?.();
            return !o;
          })
        }
      >
        <Icon />
        {!small && <span className="cp-label">{now.label}</span>}
        {!small && <ChevronDown className="cp-chev" />}
      </button>
      {open && (
        <div className={`cp-mode-menu ${up ? "up" : "down"}${left ? " left" : ""}`} role="menu" aria-label={head}>
          <div className="cp-mode-head">
            {head} {headMore && <span className="muted">{headMore}</span>}
          </div>
          {choices.map((c, i) => {
            const I = c.icon,
              on = c.extra ? !!c.on : c.id === value;
            return (
              <Fragment key={c.id}>
                {c.extra && !choices[i - 1]?.extra && <hr />}
                <button
                  type="button"
                  role={c.extra ? "menuitemcheckbox" : "menuitemradio"}
                  aria-checked={on}
                  aria-disabled={c.off || undefined}
                  className={`cp-mode-item${on ? " on" : ""}`}
                  data-mode={c.id}
                  onClick={() => {
                    if (c.off) return;
                    onPick(c.id);
                    setOpen(false);
                  }}
                >
                  <I />
                  <span>
                    <b>{c.label}</b>
                    <small>{c.tip}</small>
                  </span>
                  {on && <Check className="cp-mode-on" />}
                </button>
              </Fragment>
            );
          })}
          {foot && <div className="cp-mode-foot">{foot}</div>}
        </div>
      )}
    </div>
  );
}
