// What someone may do with a shared thing, as the share dialog picks it (ManageDialog.tsx, SharingTab.tsx): the model
// menu's quiet button (`.cp-tool.model-btn`, the name and a chevron) and the kit's `.menu` with `.menu-item`s, the one
// picked ticked, a rule before the entries that take access away. The menu floats in the top layer (a popover), so a
// dialog's scrolling body never cuts it off; it sits under the button (above when there's no room), its right edge at
// the button's, and closes on a pick, Escape, a click elsewhere, or a scroll. With `extras`, what else they may do sits
// after the roles under its `.menu-head`, as tick boxes (`SquareCheckBig`/`SquareDashed`) that switch one at a time and
// leave the menu open.
import { Check, ChevronDown, SquareCheckBig, SquareDashed } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface RoleChoice<T extends string> {
  id: T;
  label: string;
  tip?: string;
  /** A rule above it (the entries that take access away). */ sep?: boolean;
}
/** Tick boxes after the roles: their heading, the boxes, which are ticked, and what a click on one does. */
export interface RoleExtras<E extends string> {
  head: string;
  items: { id: E; label: string; tip?: string }[];
  on: readonly E[];
  onToggle: (id: E) => void;
}

export function RoleMenu<T extends string, E extends string = string>({
  value,
  shown,
  choices,
  onPick,
  title,
  disabled,
  extras,
}: {
  /** The choice that's ticked (none when it's not one of them). */
  value: T | "";
  /** What the button says. */
  shown: string;
  choices: RoleChoice<T>[];
  onPick: (id: T) => void;
  title: string;
  disabled?: boolean;
  extras?: RoleExtras<E>;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const m = pop.current,
      b = btn.current;
    if (!open || !m || !b) return;
    try {
      m.showPopover();
    } catch {
      /* shown already */
    }
    const r = b.getBoundingClientRect(),
      h = m.offsetHeight,
      w = m.offsetWidth;
    const below = window.innerHeight - r.bottom - 8 >= h || r.top - 8 < h;
    m.style.top = `${Math.max(8, below ? r.bottom + 4 : r.top - h - 4)}px`;
    m.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))}px`;
    m.querySelector<HTMLButtonElement>(".menu-item.on, .menu-item")?.focus();
    return () => {
      try {
        m.hidePopover();
      } catch {
        /* gone */
      }
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      const n = e.target as Node;
      if (!pop.current?.contains(n) && !btn.current?.contains(n)) setOpen(false);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(pop.current?.querySelectorAll<HTMLButtonElement>(".menu-item") || [])],
        at = items.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      e.stopPropagation();
      items[(at + (e.key === "ArrowDown" ? 1 : items.length - (at < 0 ? 0 : 1))) % items.length]?.focus();
    };
    const gone = (e: Event) => {
      if (!pop.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", keys, true);
    window.addEventListener("scroll", gone, true);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", keys, true);
      window.removeEventListener("scroll", gone, true);
      window.removeEventListener("resize", gone);
    };
  }, [open]);
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`cp-tool model-btn dv-role-btn${open ? " open" : ""}`}
        disabled={disabled}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{shown}</span>
        <ChevronDown />
      </button>
      {open && (
        <div ref={pop} popover="manual" className="menu dv-role-menu" role="menu" aria-label={title}>
          {choices.map((c, i) => (
            <Fragment key={c.id}>
              {extras && extras.items.length > 0 && (c.sep ? choices.findIndex((x) => x.sep) === i : false) && (
                <Boxes extras={extras} />
              )}
              {c.sep && <hr />}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={c.id === value}
                className={`menu-item${c.id === value ? " on" : ""}`}
                onClick={() => {
                  setOpen(false);
                  btn.current?.focus();
                  if (c.id !== value) onPick(c.id);
                }}
              >
                <span className="grow">
                  <b>{c.label}</b>
                  {c.tip && <small>{c.tip}</small>}
                </span>
                {c.id === value && <Check className="tick" />}
              </button>
            </Fragment>
          ))}
          {extras && extras.items.length > 0 && !choices.some((x) => x.sep) && <Boxes extras={extras} />}
        </div>
      )}
    </>
  );
}

/** The tick boxes of RoleExtras, under their heading. */
function Boxes<E extends string>({ extras }: { extras: RoleExtras<E> }) {
  return (
    <>
      <hr />
      <div className="menu-head">{extras.head}</div>
      {extras.items.map((x) => {
        const on = extras.on.includes(x.id);
        return (
          <button
            key={x.id}
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            className="menu-item"
            onClick={() => extras.onToggle(x.id)}
          >
            {on ? <SquareCheckBig /> : <SquareDashed />}
            <span className="grow">
              <b>{x.label}</b>
              {x.tip && <small>{x.tip}</small>}
            </span>
          </button>
        );
      })}
    </>
  );
}
