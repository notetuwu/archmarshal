// A terminal tab's right-click menu in the drawer: rename, find, copy all, clear, split, save to the sidebar, close.
// It closes when clicked away from, Escaped, or when the window changes.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Columns2, Copy, Eraser, Pencil, Save, Search, X } from "lucide-react";
import type { Tab, TermHandle } from "../types";
import type { TabMenuAt } from "./TabStrip";
import type { Tabs } from "./useTabs";

export function TabMenu({
  d,
  tabMenu,
  setTabMenu,
  handles,
  onSave,
}: {
  d: Tabs;
  tabMenu: TabMenuAt;
  setTabMenu: (m: TabMenuAt | null) => void;
  handles: Map<string, TermHandle>;
  onSave: (tab: Tab) => void;
}) {
  const { t: tr } = useTranslation("projects");
  const { tabs, panes, setPanes, setSide, setRenaming, show, split, close } = d;
  const menuTab = tabs.find((t) => t.id === tabMenu.id),
    isSplit = panes.length > 1;
  useEffect(() => {
    if (!tabMenu) return;
    const close = (ev: Event) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !(ev.target as HTMLElement).closest?.(".term-ctx"))
        setTabMenu(null);
    };
    const gone = () => setTabMenu(null);
    document.addEventListener("mousedown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [tabMenu]);
  if (!menuTab) return null;
  return createPortal(
    <div className="menu cs-ctx term-ctx" style={{ left: tabMenu.x, top: tabMenu.y }} role="menu">
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          setRenaming({ id: menuTab.id, text: menuTab.title });
        }}
      >
        <Pencil />
        <span className="grow">{tr("drawer.menu.rename")}</span>
        <span className="cap">F2</span>
      </button>
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          show(menuTab.id);
          requestAnimationFrame(() => handles.get(menuTab.id)?.find());
        }}
      >
        <Search />
        <span className="grow">{tr("drawer.menu.find")}</span>
        <span className="cap">Ctrl+F</span>
      </button>
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          void handles.get(menuTab.id)?.copyAll();
        }}
      >
        <Copy />
        <span className="grow">{tr("drawer.menu.copyAll")}</span>
      </button>
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          show(menuTab.id);
          handles.get(menuTab.id)?.clear();
        }}
      >
        <Eraser />
        <span className="grow">{tr("drawer.menu.clear")}</span>
      </button>
      <hr />
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          if (panes.includes(menuTab.id) && isSplit) {
            setPanes([menuTab.id]);
            setSide(0);
          } else {
            show(menuTab.id);
            requestAnimationFrame(split);
          }
        }}
      >
        <Columns2 />
        <span className="grow">
          {tr(isSplit && panes.includes(menuTab.id) ? "drawer.menu.unsplit" : "drawer.menu.split")}
        </span>
        <span className="cap">Ctrl+Shift+5</span>
      </button>
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          onSave(menuTab);
        }}
      >
        <Save />
        <span className="grow">{tr("drawer.menu.save")}</span>
      </button>
      <hr />
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setTabMenu(null);
          close(menuTab);
        }}
      >
        <X />
        <span className="grow">{tr("drawer.menu.close")}</span>
        <span className="cap">{tr("drawer.menu.middleClick")}</span>
      </button>
    </div>,
    document.body,
  );
}
