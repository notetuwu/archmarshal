// A group's row of tabs: scrolled sideways by the wheel, and a tab dropped between two lands there.
import type { RefObject } from "react";
import type { Group, Target } from "../space";
import { isTab, nameOf, type EditorCtx } from "./types";
import { TabItem } from "./TabItem";
import type { MenuAt } from "./TabMenu";

export function TabStrip({
  ctx,
  group,
  tabsEl,
  before,
  setBefore,
  dragging,
  setDragging,
  dropped,
  setMenu,
}: {
  ctx: EditorCtx;
  group: Group;
  tabsEl: RefObject<HTMLDivElement | null>;
  before: number | null;
  setBefore: (n: number | null) => void;
  dragging: string | null;
  setDragging: (path: string | null) => void;
  dropped: (e: React.DragEvent, to: Target) => void;
  setMenu: (m: MenuAt) => void;
}) {
  const active = group.active;
  const sameName = (t: (typeof group.tabs)[number]) => group.tabs.some((o) => o !== t && nameOf(o) === nameOf(t));
  return (
    <div
      className="cs-tabs"
      ref={tabsEl}
      role="tablist"
      onWheel={(e) => {
        if (e.deltaY && !e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
      }}
      onDragOver={(e) => {
        if (isTab(e)) {
          e.preventDefault();
          if (e.target === e.currentTarget) setBefore(group.tabs.length);
        }
      }}
      onDragLeave={(e) => {
        if (e.target === e.currentTarget) setBefore(null);
      }}
      onDrop={(e) => dropped(e, { group: group.id, index: before ?? group.tabs.length })}
    >
      {group.tabs.map((tb, i) => (
        <TabItem
          key={tb.path}
          ctx={ctx}
          tb={tb}
          i={i}
          active={active}
          before={before}
          setBefore={setBefore}
          dragging={dragging}
          setDragging={setDragging}
          sameName={sameName(tb)}
          setMenu={setMenu}
        />
      ))}
      {before === group.tabs.length && <i className="cs-drop-end" />}
    </div>
  );
}
