// The menu itself: the kit's .menu at the pointer (kept inside the window), its entries with their keys, greyed
// with a tooltip when they can't work, the keyboard in it while it's open. It closes on anything elsewhere.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { useTranslation } from "react-i18next";
import { keysOf, label, run } from "../../../commands";
import { planOf, type Probe } from "./probe";
import { entriesFor, type Entry } from "./entries";

export function Menu({
  view,
  probe,
  x,
  y,
  below,
  close,
}: {
  view: EditorView;
  probe: Probe;
  x: number;
  y: number;
  /** The line's height when opened at the cursor: the menu goes above the line when there's no room under it. */ below: number;
  close: (focus: boolean) => void;
}) {
  const { t } = useTranslation("codeTools");
  const [plan] = useState(() => planOf(probe));
  // (Answers that come while it's open grey what they rule out.)
  const [, redraw] = useReducer((k: number) => k + 1, 0);
  useEffect(() => probe.sub(redraw), [probe]);
  const rows = entriesFor(view, probe, plan);
  const entries = rows.filter((r): r is Entry => !!r);
  // (Opened with the keyboard, the first entry that works is the one the arrows start from.)
  const [at, setAt] = useState(() => (below ? entries.findIndex((e) => !e.off) : -1));
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  // It stays inside the window: left of the pointer, or above it, when there's no room right or below.
  useLayoutEffect(() => {
    const m = el.current!,
      w = m.offsetWidth,
      h = m.offsetHeight,
      edge = 6;
    const left = x + w + edge > innerWidth ? Math.max(edge, (below ? innerWidth - edge : x) - w) : x;
    const top =
      y + h + edge > innerHeight ? (y - below - h >= edge ? y - below - h : Math.max(edge, innerHeight - edge - h)) : y;
    setPlace({ left, top });
  }, [x, y, below]);
  // (The keyboard goes into it once it's where it belongs: what can't be seen can't take it.)
  const placed = !!place;
  useLayoutEffect(() => {
    if (placed) el.current?.focus({ preventScroll: true });
  }, [placed]);
  // It closes on a click elsewhere, when the text scrolls, when the window is left or resized, or when the keyboard
  // goes elsewhere (a key that opens the palette: onBlur below).
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && !!el.current?.contains(t);
    const away = (e: Event) => {
      if (!inside(e.target)) close(false);
    };
    // (Only a scroll that moves the text under the menu: a chat that's being written beside the code scrolls too.)
    const moved = (e: Event) => {
      if (e.target instanceof Node && e.target.contains(view.dom)) close(false);
    };
    const gone = () => close(false);
    document.addEventListener("mousedown", away, true);
    document.addEventListener("scroll", moved, true);
    document.addEventListener("wheel", away, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      document.removeEventListener("scroll", moved, true);
      document.removeEventListener("wheel", away, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [close, view]);
  const pick = (e: Entry) => {
    if (e.off) return;
    close(true);
    e.before?.(view);
    run(e.id, view);
  };
  const step = (by: number, from = at) => {
    for (let i = 1; i <= entries.length; i++) {
      const n = (((from + by * i) % entries.length) + entries.length) % entries.length;
      if (!entries[n].off) return setAt(n);
    }
  };
  const keys = (ev: React.KeyboardEvent) => {
    const k = ev.key;
    if (k === "ArrowDown") step(1);
    else if (k === "ArrowUp") step(-1, Math.max(at, 0));
    else if (k === "Home" || k === "PageUp") step(1, -1);
    else if (k === "End" || k === "PageDown") step(-1, 0);
    else if (k === "Enter" || k === " ") {
      if (entries[at]) pick(entries[at]);
    } else if (k === "Escape" || k === "Tab") close(true);
    else return;
    ev.preventDefault();
    ev.stopPropagation();
  };
  useEffect(() => {
    el.current?.querySelector(".menu-item.at")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div
      ref={el}
      className="menu cs-ctx cs-code-ctx"
      role="menu"
      aria-label={t("menu.aria")}
      tabIndex={-1}
      style={place ? place : { left: 0, top: 0, visibility: "hidden" }}
      onKeyDown={keys}
      onContextMenu={(ev) => ev.preventDefault()}
      onMouseLeave={() => setAt(-1)}
      onBlur={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget)) close(false);
      }}
      aria-activedescendant={at >= 0 ? `cs-code-ctx-${at}` : undefined}
    >
      {rows.map((e, i) => {
        if (!e) return <hr key={i} />;
        const n = entries.indexOf(e),
          k = keysOf(e.id)[0],
          Icon = e.icon;
        return (
          <button
            type="button"
            key={e.id}
            id={`cs-code-ctx-${n}`}
            role="menuitem"
            tabIndex={-1}
            className={`menu-item${n === at ? " at" : ""}`}
            aria-disabled={e.off ? true : undefined}
            title={e.off || e.tip}
            onMouseMove={() => {
              if (!e.off && at !== n) setAt(n);
            }}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => pick(e)}
          >
            <Icon />
            <span className="grow">{e.title}</span>
            {(k || e.keys) && <span className="cap">{k ? label(k) : e.keys}</span>}
          </button>
        );
      })}
    </div>
  );
}
