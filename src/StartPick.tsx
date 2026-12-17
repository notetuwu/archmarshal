// Settings → Start page, the picker of a project or an app to open with: the model menu's button and list, with a
// search field when the list is long.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

/** A picker of one thing out of a list: the model menu's button and `.menu` (docs/ui.md, "Use this same menu for any
 *  other prominent picker"). */
export function StartPick({
  words: say,
  value,
  items,
  onChange,
  empty,
}: {
  words: { pick: string; find: string; none: string };
  value: string;
  items: { id: string; name: string; note?: string }[];
  onChange: (id: string) => void;
  empty: string;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const picked = items.find((x) => x.id === value);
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
  // Whichever side has more room, and the room it has: the list shrinks and scrolls inside.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect(),
      box = (wrap.current.closest(".set-body") || document.documentElement).getBoundingClientRect();
    const above = r.top - box.top,
      below = box.bottom - r.bottom,
      upward = above > below;
    setUp(upward);
    menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
    wrap.current.querySelector<HTMLElement>(".menu-item.on")?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((x) => words.every((w) => `${x.name} ${x.note || ""}`.toLowerCase().includes(w)));
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setFind("");
    wrap.current?.querySelector("button")?.focus();
  };
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = [...(wrap.current?.querySelectorAll<HTMLElement>(".menu-item") || [])];
    if (!list.length) return;
    e.preventDefault();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + list.length) % list.length].focus();
  };
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button
        type="button"
        className={`btn ai-model${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>{picked?.name || say.pick}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {items.length > 8 && (
            <input
              className="menu-find"
              autoFocus
              placeholder={say.find}
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) {
                  e.preventDefault();
                  choose(shown[0].id);
                }
              }}
            />
          )}
          <div className="menu-list">
            {shown.map((x) => (
              <button
                type="button"
                key={x.id}
                role="option"
                aria-selected={x.id === value}
                className={`menu-item${x.id === value ? " on" : ""}`}
                onClick={() => choose(x.id)}
                title={x.note || undefined}
              >
                <span className="grow">
                  {x.name}
                  {x.note && <small className="menu-hint"> {x.note}</small>}
                </span>
                {x.id === value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
            {!shown.length && <div className="menu-empty">{items.length ? say.none : empty}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
