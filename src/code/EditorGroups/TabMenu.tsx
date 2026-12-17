// The menu of a tab (a right-click on it): split it off right or down, keep it open, close it or the others. It
// closes on a click elsewhere, Escape, or when the window loses focus or changes size.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Columns2, Pin, Rows2, X } from "lucide-react";
import type { Group } from "../space";
import type { EditorCtx } from "./types";

/** Where the menu is, and for which tab. */
export type MenuAt = { x: number; y: number; path: string };

/** The menu of a tab (a right-click on it). */
export function useTabMenu() {
  const [menu, setMenu] = useState<MenuAt | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (ev: Event) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !(ev.target as HTMLElement).closest?.(".cs-ctx"))
        setMenu(null);
    };
    const gone = () => setMenu(null);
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
  }, [menu]);
  return [menu, setMenu] as const;
}

export function TabMenu({
  ctx,
  group,
  menu,
  setMenu,
}: {
  ctx: EditorCtx;
  group: Group;
  menu: MenuAt;
  setMenu: (m: MenuAt | null) => void;
}) {
  const { t } = useTranslation("code");
  const many = group.tabs.length > 1;
  return createPortal(
    <div className="menu cs-ctx" style={{ left: menu.x, top: menu.y }} role="menu">
      {(
        [
          [Columns2, t("editorGroups.split.right"), () => ctx.move(menu.path, { edge: "right", of: group.id }), !many],
          [Rows2, t("editorGroups.split.down"), () => ctx.move(menu.path, { edge: "down", of: group.id }), !many],
        ] as const
      ).map(([Icon, label, run, off]) => (
        <button
          key={label}
          type="button"
          className="menu-item"
          disabled={off}
          title={off ? t("editorGroups.split.needTip") : undefined}
          onClick={() => {
            setMenu(null);
            run();
          }}
        >
          <Icon />
          <span className="grow">{label}</span>
        </button>
      ))}
      <hr />
      {group.tabs.find((t) => t.path === menu.path)?.preview && (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            setMenu(null);
            ctx.pin(menu.path);
          }}
        >
          <Pin />
          <span className="grow">{t("editorGroups.menu.keepOpen")}</span>
        </button>
      )}
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          setMenu(null);
          ctx.close(menu.path);
        }}
      >
        <X />
        <span className="grow">{t("common:actions.close")}</span>
        <span className="cap">{t("editorGroups.menu.middleClick")}</span>
      </button>
      <button
        type="button"
        className="menu-item"
        disabled={!many}
        onClick={() => {
          setMenu(null);
          ctx.closeOthers(menu.path);
        }}
      >
        <X />
        <span className="grow">{t("editorGroups.menu.closeOthers")}</span>
      </button>
    </div>,
    document.body,
  );
}
