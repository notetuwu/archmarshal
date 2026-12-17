// A tile of a project's chats: its strip of tabs (Tab.tsx), the list of them all when the strip is crowded, "+" for a
// new chat, and the chat in front; while a tab is dragged, where it would land in this tile.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Plus } from "lucide-react";
import { ChatMenu } from "../ChatMenu";
import { canSplit, type Edge, type Group, type Target } from "../../code/space";
import { DRAG, type TilesCtx } from "./types";
import { Tab } from "./Tab";
import { TabMenu, type TabMenuAt } from "./TabMenu";
import { useCrowded } from "./useCrowded";

export function Tile({
  ctx,
  group,
  dragging,
  setDragging,
}: {
  ctx: TilesCtx;
  group: Group;
  dragging: string | null;
  setDragging: (key: string | null) => void;
}) {
  const { t: tr } = useTranslation("projects");
  const { space } = ctx;
  const tabsEl = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null);
  /** Where the dragged tab would land in this tile: among the tabs (before which one), or on the chat (which part). */
  const [over, setOver] = useState<Edge | "middle" | null>(null);
  const [before, setBefore] = useState<number | null>(null);
  /** The tab whose title is being changed (double-clicked). */
  const [naming, setNaming] = useState<string | null>(null);
  /** The menu of a tab (a right-click on it). */
  const [menu, setMenu] = useState<TabMenuAt | null>(null);
  const active = group.active,
    focused = space.focus === group.id;
  // What this tile's tabs show is put into it: every tab's element, the chosen one in sight.
  const keys = group.tabs.map((t) => t.path).join("\n");
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    for (const t of group.tabs) {
      const h = ctx.host(t.path);
      if (h.parentElement !== el) el.appendChild(h);
      h.hidden = t.path !== active;
    }
  }, [keys, active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    tabsEl.current?.querySelector(".cs-tab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, group.tabs.length]);
  // When the strip can't show all its tabs, a button before "+" lists them (as VS Code's "show opened editors").
  const [listing, setListing] = useState<HTMLElement | null>(null);
  const names = group.tabs.map((t) => ctx.title(t.path)).join("\n");
  const crowded = useCrowded(tabsEl, keys, names);

  const isTab = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG);
  /** Which part of the chat the pointer is over: an edge (when a tile can go there), else the middle. */
  const partAt = (e: React.DragEvent): Edge | "middle" => {
    const r = e.currentTarget.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height;
    const edge: Edge | null = x < 0.22 ? "left" : x > 0.78 ? "right" : y > 0.7 ? "down" : y < 0.22 ? "up" : null;
    return edge && dragging != null && canSplit(space, dragging, group.id) ? edge : "middle"; // (a tile's only tab has nothing to split off)
  };
  const dropped = (e: React.DragEvent, to: Target) => {
    const key = e.dataTransfer.getData(DRAG);
    e.preventDefault();
    setOver(null);
    setBefore(null);
    setDragging(null);
    if (key) ctx.move(key, to);
  };

  return (
    <section
      className={`cs-group pj-tile${focused ? " focused" : ""}`}
      aria-label={tr("tiles.aria")}
      onMouseDownCapture={() => {
        if (!focused) ctx.focusGroup(group.id);
      }}
      onFocusCapture={() => {
        if (!focused) ctx.focusGroup(group.id);
      }}
    >
      <div className="cs-tabbar">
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
          {group.tabs.map((t, i) => (
            <Tab
              key={t.path}
              ctx={ctx}
              t={t}
              i={i}
              active={active}
              naming={naming}
              setNaming={setNaming}
              before={before}
              setBefore={setBefore}
              dragging={dragging}
              setDragging={setDragging}
              setMenu={setMenu}
              isTab={isTab}
            />
          ))}
          {before === group.tabs.length && <i className="cs-drop-end" />}
        </div>
        <div className="cs-tabtools">
          {(crowded || listing) && (
            <button
              type="button"
              className={`icon-btn pj-tabs-more${listing ? " on" : ""}`}
              aria-haspopup="menu"
              aria-expanded={!!listing}
              title={tr("tiles.allTabsTip", { count: group.tabs.length })}
              onClick={(e) => {
                const b = e.currentTarget;
                setListing((w) => (w ? null : b));
              }}
            >
              <ChevronDown />
              <b>{group.tabs.length}</b>
            </button>
          )}
          <button type="button" className="icon-btn" title={tr("tiles.newChatTip")} onClick={() => ctx.add(group.id)}>
            <Plus />
          </button>
        </div>
      </div>
      <div className="pj-tile-body" ref={body}>
        {dragging && (
          <div
            className="cs-dropzone"
            onDragOver={(e) => {
              if (isTab(e)) {
                e.preventDefault();
                const p = partAt(e);
                if (p !== over) setOver(p);
              }
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              const p = partAt(e);
              dropped(e, p === "middle" ? { group: group.id } : { edge: p, of: group.id });
            }}
          >
            {over && <div className={`cs-drop ${over}`} />}
          </div>
        )}
      </div>
      {listing && (
        <ChatMenu
          anchor={listing}
          right
          label={tr("tiles.menuAria")}
          groups={[
            {
              name: tr("tiles.tabs"),
              note: String(group.tabs.length),
              entries: group.tabs.map((t) => ({ ...ctx.entry(t.path), front: t.path === active })),
            },
          ]}
          onPick={(e) => ctx.go(e.key)}
          onClose={() => setListing(null)}
        />
      )}
      {menu && <TabMenu ctx={ctx} group={group} menu={menu} setMenu={setMenu} />}
    </section>
  );
}
