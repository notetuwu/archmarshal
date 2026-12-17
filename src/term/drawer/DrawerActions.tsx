// The terminal drawer's buttons at the right of its bar: a note when something failed, find, save, split, the menu of
// shells for a new terminal, maximize and fold.
import { useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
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
  Terminal as TerminalIcon,
  TriangleAlert,
} from "lucide-react";
import type { ShellInfo } from "../../../shared/term";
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
}) {
  const { t: tr } = useTranslation("projects");
  const { tabs, panes, active, note, spawn, split } = d;
  const { max, setMax } = size;
  const menuEl = useRef<HTMLDivElement>(null);
  // The shell menu closes when it's clicked away from or Escaped.
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuEl.current?.contains(e.target as Node)) setMenu(false);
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
  const shown = tabs.find((t) => t.id === active);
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
      <div className="menu-wrap" ref={menuEl}>
        <button
          className="icon-btn"
          title={tr("drawer.newTip")}
          aria-haspopup="menu"
          onClick={() => setMenu((m) => !m)}
        >
          <Plus />
        </button>
        {menu && (
          <div className="menu up term-menu" role="menu">
            {shells.map((s) => (
              <button
                key={s.id}
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  void spawn({ shell: s.id }, true);
                }}
              >
                <TerminalIcon />
                <span className="grow">{s.label}</span>
                {s.id === usual && <Check />}
              </button>
            ))}
            {!shells.length && <span className="menu-item quiet">{tr("drawer.noShells")}</span>}
          </div>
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
