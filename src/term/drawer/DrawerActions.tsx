// The terminal drawer's buttons at the right of its bar: a note when something failed, find, save, split, the menu of
// shells and saved terminals for a new one, maximize and fold. Without the terminals in front only the last two.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  Check,
  ChevronDown,
  Columns2,
  Maximize2,
  Minimize2,
  Plus,
  Save,
  Search,
  Server,
  Terminal as TerminalIcon,
  TriangleAlert,
} from "lucide-react";
import type { SavedTerm, ShellInfo } from "../../../shared/term";
import type { Tab, TermHandle } from "../types";
import { stored } from "./store";
import type { Size } from "./useDrawerSize";
import type { Tabs } from "./useTabs";

export function DrawerActions({
  d,
  size,
  shells,
  menu,
  setMenu,
  handles,
  folder,
  onSave,
  onClose,
  terminals,
  saved,
  onOpenSaved,
  onNewSaved,
}: {
  d: Tabs;
  size: Size;
  shells: ShellInfo[];
  /** The menu of shells is open. */ menu: boolean;
  setMenu: Dispatch<SetStateAction<boolean>>;
  handles: Map<string, TermHandle>;
  folder: string;
  onSave: (tab: Tab) => void;
  onClose: () => void;
  /** The terminals are the part in front. */ terminals: boolean;
  saved: SavedTerm[];
  onOpenSaved: (t: SavedTerm) => void;
  onNewSaved: () => void;
}) {
  const { t: tr } = useTranslation("projects");
  const { tabs, panes, active, note, spawn, split } = d;
  const { max, setMax } = size;
  const menuEl = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null);
  // (The menu is on the page's body, over the button: inside the drawer, which is frosted itself, its own glass would
  // blur nothing.)
  const [at, setAt] = useState({ right: 0, bottom: 0 });
  useLayoutEffect(() => {
    if (!menu) return;
    const fit = () => {
      const r = menuEl.current?.getBoundingClientRect();
      if (r) setAt({ right: Math.max(6, innerWidth - r.right), bottom: innerHeight - r.top + 4 });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [menu]);
  // The shell menu closes when it's clicked away from or Escaped.
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      const on = e.target as Node;
      if (!menuEl.current?.contains(on) && !list.current?.contains(on)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [menu]);

  // The shell last picked (for this folder, else at all): it's ticked in the menu, so it's read when the menu opens
  // (a pick, which closes the menu, is what changes it), not at every drawing of the bar.
  const usual = useMemo(
    () => (menu ? stored("term-shells", {} as Record<string, string>)[folder] || stored("term-shell", "") : ""),
    [menu, folder],
  );
  const shown = terminals ? tabs.find((t) => t.id === active) : undefined;
  const running = new Set(tabs.map((t) => t.savedId));
  const picked = (does: () => void) => () => {
    setMenu(false);
    does();
  };
  const isSplit = panes.length > 1;
  return (
    <div className="term-acts">
      {note && (
        <span className="term-note">
          <TriangleAlert /> {note}
        </span>
      )}
      {shown && (
        <button className="icon-btn" title={tr("drawer.findTip")} onClick={() => handles.get(shown.id)?.find()}>
          <Search />
        </button>
      )}
      {shown && (
        <button className="icon-btn" title={tr("drawer.saveTip")} onClick={() => onSave(shown)}>
          <Save />
        </button>
      )}
      {shown && (
        <button
          className={`icon-btn${isSplit ? " on" : ""}`}
          title={tr(isSplit ? "drawer.unsplitTip" : "drawer.splitTip")}
          aria-pressed={isSplit}
          onClick={split}
        >
          <Columns2 />
        </button>
      )}
      <div className="menu-wrap" ref={menuEl} hidden={!terminals}>
        <button
          className="icon-btn"
          title={tr("drawer.newTip")}
          aria-haspopup="menu"
          onClick={() => setMenu((m) => !m)}
        >
          <Plus />
        </button>
        {menu &&
          createPortal(
            <div className="menu up term-menu" role="menu" ref={list} style={at}>
              {shells.map((s) => (
                <button
                  key={s.id}
                  className="menu-item"
                  role="menuitem"
                  onClick={picked(() => void spawn({ shell: s.id }, true))}
                >
                  <TerminalIcon />
                  <span className="grow">{s.label}</span>
                  {s.id === usual && <Check />}
                </button>
              ))}
              {!shells.length && <span className="menu-item quiet">{tr("drawer.noShells")}</span>}
              <div className="menu-head">{tr("drawer.saved")}</div>
              {saved.map((s) => (
                <button
                  key={s.id}
                  className="menu-item"
                  role="menuitem"
                  title={s.kind === "ssh" ? `${s.user}@${s.host}` : s.folder}
                  onClick={picked(() => onOpenSaved(s))}
                >
                  {s.kind === "ssh" ? <Server /> : <TerminalIcon />}
                  <span className="grow">{s.name}</span>
                  {running.has(s.id) && <span className="dot up" title={tr("drawer.savedRunning")} />}
                </button>
              ))}
              <button className="menu-item quiet-act" role="menuitem" onClick={picked(onNewSaved)}>
                <Plus />
                <span className="grow">{tr("drawer.saveNew")}</span>
              </button>
            </div>,
            document.body,
          )}
      </div>
      <button
        className="icon-btn"
        title={tr(max ? "drawer.restoreTip" : "drawer.maxTip")}
        aria-pressed={max}
        onClick={() => setMax((m) => !m)}
      >
        {max ? <Minimize2 /> : <Maximize2 />}
      </button>
      <button
        className="icon-btn"
        title={tr("drawer.collapseTip")}
        onClick={() => {
          setMax(false);
          onClose();
        }}
      >
        <ChevronDown />
      </button>
    </div>
  );
}
