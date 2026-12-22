// A right-click menu from a list of entries that may have submenus (Drive's): short rows, an icon, the words, the key
// at the right, rules between groups, at the pointer and kept inside the window. Every row keeps room for an icon, so
// the words line up whether it has one or not. An entry with a submenu opens it beside itself, on the page's body too:
// inside a menu with the glass of a background picture, a fixed box would be placed by the menu.
import { Check, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTopLayer } from "./layer";
import { PageItems } from "./PageItems";

export interface CtxItem {
  id: string;
  icon?: ComponentType;
  /** Something of its own before the words in place of an icon (a colour dot). */
  mark?: ReactNode;
  label?: string;
  onPick?: () => void;
  /** The chosen one: a tick at the right. */
  tick?: boolean;
  sub?: CtxItem[];
  /** A rule, nothing else. */
  sep?: boolean;
  /** The key it comes with, shown at the right. */
  keys?: string;
}

const SUB_W = 200,
  LINGER = 220;

function MenuBox({
  x,
  y,
  items,
  onClose,
  onEnter,
}: {
  x: number;
  y: number;
  items: CtxItem[];
  onClose: () => void;
  onEnter?: () => void;
}) {
  const el = useRef<HTMLDivElement>(null),
    linger = useRef<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [sub, setSub] = useState<{ i: number; x: number; y: number } | null>(null);
  useTopLayer(el);
  useLayoutEffect(() => {
    const m = el.current!,
      w = m.offsetWidth,
      h = m.offsetHeight,
      edge = 6;
    setPos({
      left: Math.max(edge, Math.min(x, innerWidth - edge - w)),
      top: Math.max(edge, Math.min(y, innerHeight - edge - h)),
    });
  }, [x, y]);
  useEffect(
    () => () => {
      if (linger.current) clearTimeout(linger.current);
    },
    [],
  );
  useEffect(() => {
    if (onEnter) return; // (a submenu: its parent listens)
    const away = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest(".ctx-box"))) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("scroll", away, true);
    document.addEventListener("keydown", key, true);
    addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("scroll", away, true);
      document.removeEventListener("keydown", key, true);
      removeEventListener("resize", onClose);
    };
  }, [onClose, onEnter]);
  const openSub = (i: number, btn: HTMLElement) => {
    if (linger.current) {
      clearTimeout(linger.current);
      linger.current = null;
    }
    const r = btn.getBoundingClientRect();
    setSub({
      i,
      x: r.right + SUB_W + 8 > innerWidth ? Math.max(6, r.left - SUB_W - 2) : r.right + 2,
      y: Math.max(6, r.top - 5),
    });
  };
  const closeSubLater = (i: number) => {
    if (linger.current) clearTimeout(linger.current);
    linger.current = window.setTimeout(() => {
      setSub((s) => (s?.i === i ? null : s));
      linger.current = null;
    }, LINGER);
  };
  const lead = (it: CtxItem) => <span className="ctx-ic">{it.mark ?? (it.icon ? <it.icon /> : null)}</span>;
  return (
    <div
      ref={el}
      className="menu cs-ctx ctx-box"
      role="menu"
      style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
      onPointerEnter={onEnter}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it, i) =>
        it.sep ? (
          <hr key={it.id} />
        ) : it.sub ? (
          <button
            type="button"
            key={it.id}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={sub?.i === i}
            className={`menu-item${sub?.i === i ? " on" : ""}`}
            onPointerEnter={(e) => openSub(i, e.currentTarget)}
            onPointerLeave={() => closeSubLater(i)}
            onClick={(e) => (sub?.i === i ? setSub(null) : openSub(i, e.currentTarget))}
          >
            {lead(it)}
            <span className="grow">{it.label}</span>
            <ChevronRight className="ctx-sub" />
          </button>
        ) : (
          <button
            type="button"
            key={it.id}
            role="menuitem"
            className="menu-item"
            onPointerEnter={() => setSub(null)}
            onClick={() => {
              onClose();
              it.onPick?.();
            }}
          >
            {lead(it)}
            <span className="grow">{it.label}</span>
            {it.keys && <span className="cap">{it.keys}</span>}
            {it.tick && <Check className="ctx-tick" />}
          </button>
        ),
      )}
      {!onEnter && <PageItems close={onClose} />}
      {sub &&
        items[sub.i]?.sub &&
        createPortal(
          <MenuBox
            x={sub.x}
            y={sub.y}
            items={items[sub.i].sub!}
            onClose={onClose}
            onEnter={() => {
              if (linger.current) {
                clearTimeout(linger.current);
                linger.current = null;
              }
            }}
          />,
          document.body,
        )}
    </div>
  );
}

/** The one menu that's open, where the pointer was. */
export function CtxMenu({ x, y, items, onClose }: { x: number; y: number; items: CtxItem[]; onClose: () => void }) {
  return createPortal(<MenuBox x={x} y={y} items={items} onClose={onClose} />, document.body);
}
