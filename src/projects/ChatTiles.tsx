// A project's chats tiled like the files beside them (code/EditorGroups.tsx): one tile or several, side by side or
// one above the other, each with a strip of tabs of its own. A tab is dragged to another tile's strip to move it
// there, or to an edge of a tile (or of the whole area) to give it a tile of its own; the lines between tiles are
// dragged to share the room. The layout is the same tree as the files' (code/space.ts), with a tab's `path` being the
// tab's key here. What a tab shows is made by whoever uses this (`host` gives the element that holds it), so a chat
// moved to another tile is the same chat, with what was typed in it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ChevronDown, Columns2, Plus, Rows2, X } from "lucide-react";
import { RenameField } from "./Rename";
import { ChatMenu, type ChatEntry } from "./ChatMenu";
import { canSplit, groupsOf, type Edge, type Group, type Node, type Space, type Target } from "../code/space";

export interface TilesCtx {
  space: Space;
  /** A tab's name, what stands before it (what the chat is doing; the home's icon), and whether it can be closed
   *  and moved (the project's home can't). */
  title: (key: string) => string;
  mark: (key: string) => ReactNode;
  fixed: (key: string) => boolean;
  /** Gives a tab's chat a new title; undefined for a tab whose chat can't be renamed (the Overview, a chat not made yet). */
  rename?: (key: string) => ((title: string) => void) | undefined;
  /** The element that holds what a tab shows. */
  host: (key: string) => HTMLElement;
  activate: (key: string) => void;
  close: (key: string) => void;
  focusGroup: (id: string) => void;
  move: (key: string, to: Target) => void;
  resize: (split: string, i: number, at: number) => void;
  evenOut: (split: string, i: number) => void;
  /** "+" in a tile's strip: a new chat there. */
  add: (group: string) => void;
  /** A tab as the list of a tile's tabs shows it (when its strip can't show them all), and going to one: its tab in
   *  front, its tile focused, the keyboard in its message box. */
  entry: (key: string) => ChatEntry;
  go: (key: string) => void;
}
const DRAG = "application/x-project-chat";

export function ChatTiles({ ctx }: { ctx: TilesCtx }) {
  /** The tab being dragged (the tiles then show where it can be dropped), and the edge of the whole area it's over. */
  const [dragging, setDragging] = useState<string | null>(null);
  const [outer, setOuter] = useState<Edge | null>(null);
  const { space } = ctx;
  const can = dragging != null && canSplit(space, dragging, "") && groupsOf(space).length > 1;
  // A drag that ends anywhere (dropped outside, Escape) is over.
  useEffect(() => {
    if (!dragging) return setOuter(null);
    const end = () => setDragging(null);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, [dragging]);
  return (
    <div className={`cs-cols pj-tiles${groupsOf(space).length > 1 ? " many" : ""}`}>
      {space.root && <NodeView ctx={ctx} node={space.root} dragging={dragging} setDragging={setDragging} />}
      {can &&
        (["left", "right", "up", "down"] as Edge[]).map((edge) => (
          <div
            key={edge}
            className={`cs-outer ${edge}`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DRAG)) {
                e.preventDefault();
                if (outer !== edge) setOuter(edge);
              }
            }}
            onDragLeave={() => setOuter(null)}
            onDrop={(e) => {
              const key = e.dataTransfer.getData(DRAG);
              e.preventDefault();
              setOuter(null);
              setDragging(null);
              if (key) ctx.move(key, { edge, of: "" });
            }}
          />
        ))}
      {can && outer && <div className={`cs-drop whole ${outer}`} />}
    </div>
  );
}

/** A tile, or a split with its children and a line to drag between each two. */
function NodeView({
  ctx,
  node,
  dragging,
  setDragging,
}: {
  ctx: TilesCtx;
  node: Node;
  dragging: string | null;
  setDragging: (key: string | null) => void;
}) {
  const { t } = useTranslation("projects");
  const box = useRef<HTMLDivElement>(null);
  if (node.kind === "pane") return <Tile ctx={ctx} group={node} dragging={dragging} setDragging={setDragging} />;
  const row = node.dir === "row";
  const drag = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    const area = box.current?.getBoundingClientRect();
    if (e.button !== 0 || !area) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) =>
      ctx.resize(node.id, i, row ? (ev.clientX - area.left) / area.width : (ev.clientY - area.top) / area.height);
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div className={`cs-splitbox${row ? "" : " stacked"}`} ref={box}>
      {node.kids.map((kid, i) => (
        <div key={kid.id} className="cs-kid" style={{ flex: `${node.sizes[i] || 1} 1 0` }}>
          {i > 0 && (
            <div
              className={`cs-split${row ? "" : " flat"}`}
              role="separator"
              aria-orientation={row ? "vertical" : "horizontal"}
              title={t("tiles.resizeTip")}
              onPointerDown={drag(i - 1)}
              onDoubleClick={() => ctx.evenOut(node.id, i - 1)}
            />
          )}
          <NodeView ctx={ctx} node={kid} dragging={dragging} setDragging={setDragging} />
        </div>
      ))}
    </div>
  );
}

function Tile({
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
  const [menu, setMenu] = useState<{ x: number; y: number; key: string } | null>(null);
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
  const active = group.active,
    focused = space.focus === group.id,
    many = group.tabs.length > 1;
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
  const [crowded, setCrowded] = useState(false);
  const [listing, setListing] = useState<HTMLElement | null>(null);
  const names = group.tabs.map((t) => ctx.title(t.path)).join("\n");
  useEffect(() => {
    const el = tabsEl.current;
    if (!el) return;
    // (Tabs give up room before they scroll out of sight: the strip is crowded once they're squeezed, a name cut
    // short in a tab narrower than a tab can be, or once they scroll.)
    const look = () =>
      setCrowded(
        el.scrollWidth > el.clientWidth + 1 ||
          [...el.querySelectorAll<HTMLElement>(".cs-tab")].some((t) => {
            const name = t.querySelector<HTMLElement>(".cs-tab-name"),
              most = parseFloat(getComputedStyle(t).maxWidth) || Infinity;
            return !!name && name.scrollWidth > name.clientWidth + 1 && t.offsetWidth < most - 2;
          }),
      );
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [keys, names]);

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
          {group.tabs.map((t, i) => {
            const fixed = ctx.fixed(t.path),
              name = ctx.title(t.path),
              rename = ctx.rename?.(t.path);
            return (
              <div
                key={t.path}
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
          })}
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
      {menu &&
        createPortal(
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
        )}
    </section>
  );
}
