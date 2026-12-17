// One tab in a tile's strip: what the chat is doing, its name (renamed with a double click), and its close button.
// It's dragged to move it; a middle click closes it, a right-click opens its menu (TabMenu.tsx).
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { RenameField } from "../Rename";
import { DRAG, type TilesCtx } from "./types";
import type { TabMenuAt } from "./TabMenu";
import type { Group } from "../../code/space";

export function Tab({
  ctx,
  t,
  i,
  active,
  naming,
  setNaming,
  before,
  setBefore,
  dragging,
  setDragging,
  setMenu,
  isTab,
}: {
  ctx: TilesCtx;
  t: Group["tabs"][number];
  i: number;
  active: Group["active"];
  naming: string | null;
  setNaming: (key: string | null) => void;
  before: number | null;
  setBefore: (i: number | null) => void;
  dragging: string | null;
  setDragging: (key: string | null) => void;
  setMenu: (m: TabMenuAt | null) => void;
  isTab: (e: React.DragEvent) => boolean;
}) {
  const { t: tr } = useTranslation("projects");
  const fixed = ctx.fixed(t.path),
    name = ctx.title(t.path),
    rename = ctx.rename?.(t.path);
  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={t.path === active}
      draggable={!fixed && naming !== t.path}
      title={rename ? tr("tiles.tabTip", { name }) : name}
      className={`cs-tab pj-tab${t.path === active ? " on" : ""}${fixed ? " fixed" : ""}${before === i ? " drop-before" : ""}${dragging === t.path ? " dragged" : ""}`}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG, t.path);
        e.dataTransfer.effectAllowed = "move";
        setDragging(t.path);
      }}
      onDragEnd={() => {
        setDragging(null);
        setBefore(null);
      }}
      onDragOver={(e) => {
        if (isTab(e)) {
          e.preventDefault();
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          setBefore(e.clientX < r.left + r.width / 2 ? i : i + 1);
        }
      }}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1 && !fixed) ctx.close(t.path);
      }}
      onContextMenu={(e) => {
        if (fixed) return;
        e.preventDefault();
        setMenu({
          x: Math.min(e.clientX, window.innerWidth - 224),
          y: Math.min(e.clientY, window.innerHeight - 190),
          key: t.path,
        });
      }}
      onClick={() => ctx.activate(t.path)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          ctx.activate(t.path);
        }
      }}
    >
      {ctx.mark(t.path)}
      {naming === t.path && rename ? (
        <RenameField
          title={name}
          onDone={(n) => {
            setNaming(null);
            if (n) rename(n);
          }}
        />
      ) : (
        <span
          className="cs-tab-name"
          onDoubleClick={
            rename
              ? (e) => {
                  e.stopPropagation();
                  setNaming(t.path);
                }
              : undefined
          }
        >
          {name}
        </span>
      )}
      {!fixed && (
        <button
          type="button"
          className="icon-btn cs-tab-x"
          tabIndex={-1}
          title={tr("tiles.closeTip")}
          onClick={(e) => {
            e.stopPropagation();
            ctx.close(t.path);
          }}
        >
          <X />
          <i />
        </button>
      )}
    </div>
  );
}
