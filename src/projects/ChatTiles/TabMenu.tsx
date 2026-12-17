// A tab's menu (a right-click on it): split it off to the right or down, or close it. It closes on a click elsewhere,
// Escape, or the window left or resized.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Columns2, Rows2, X } from "lucide-react";
import type { Group } from "../../code/space";
import type { TilesCtx } from "./types";

export interface TabMenuAt {
  x: number;
  y: number;
  key: string;
}

export function TabMenu({
  ctx,
  group,
  menu,
  setMenu,
}: {
  ctx: TilesCtx;
  group: Group;
  menu: TabMenuAt;
  setMenu: (m: TabMenuAt | null) => void;
}) {
  const { t: tr } = useTranslation("projects");
  const many = group.tabs.length > 1;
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
  return createPortal(
    <div className="menu cs-ctx" style={{ left: menu.x, top: menu.y }} role="menu">
      {(
        [
          [Columns2, tr("tiles.splitRight"), "right"],
          [Rows2, tr("tiles.splitDown"), "down"],
        ] as const
      ).map(([Icon, label, edge]) => (
        <button
          key={edge}
          type="button"
          className="menu-item"
          disabled={!many}
          title={!many ? tr("tiles.splitOffTip") : undefined}
          onClick={() => {
            const key = menu.key;
            setMenu(null);
            ctx.move(key, { edge, of: group.id });
          }}
        >
          <Icon />
          <span className="grow">{label}</span>
        </button>
      ))}
      <hr />
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          const key = menu.key;
          setMenu(null);
          ctx.close(key);
        }}
      >
        <X />
        <span className="grow">{tr("common:actions.close")}</span>
        <span className="cap">{tr("tiles.middleClick")}</span>
      </button>
    </div>,
    document.body,
  );
}
