// A tab's menu (a right-click on it): rename or delete its chat, split it off to the right or down, or close it.
import { useTranslation } from "react-i18next";
import { Columns2, Pencil, Rows2, Trash2, X } from "lucide-react";
import { Item, Pop } from "../../ContextMenu";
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
  setNaming,
}: {
  ctx: TilesCtx;
  group: Group;
  menu: TabMenuAt;
  setMenu: (m: TabMenuAt | null) => void;
  /** The tab whose title is being changed. */ setNaming: (key: string) => void;
}) {
  const { t: tr } = useTranslation("projects");
  const many = group.tabs.length > 1;
  return (
    <Pop page at={menu} onClose={() => setMenu(null)} label={tr("common:contextMenu.aria")}>
      {ctx.rename?.(menu.key) && (
        <>
          <Item
            icon={Pencil}
            label={tr("common:actions.rename")}
            onClick={() => {
              setMenu(null);
              setNaming(menu.key);
            }}
          />
          <Item
            icon={Trash2}
            label={tr("common:actions.delete")}
            onClick={() => {
              setMenu(null);
              ctx.remove(menu.key);
            }}
          />
          <hr />
        </>
      )}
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
    </Pop>
  );
}
