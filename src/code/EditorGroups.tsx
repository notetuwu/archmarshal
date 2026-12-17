// The open files of code mode, drawn: groups of tabs side by side and above each other (space.ts says how they're
// laid out), each with its tabs, its buttons and its own editor. A tab is dragged to another group's tabs, or onto a
// group's editor: its middle to join that group, an edge to get a group of its own there.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Trans, useTranslation } from "react-i18next";
import {
  AppWindow,
  Columns2,
  FileDiff,
  GitCommitHorizontal,
  LoaderCircle,
  PanelBottom,
  PanelRight,
  Pin,
  RefreshCw,
  Rows2,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Editors } from "./cm";
import { baseName, dirName, fileKind, fmtSize, previewOf } from "./files";
import { ImageView, MarkdownSide, SvgSide, WebView } from "./Previews";
import {
  canSplit,
  groupsOf,
  type Doc,
  type Edge,
  type Group,
  type Node,
  type Space,
  type Tab,
  type Target,
} from "./space";
import { Breadcrumbs, useCrumbsShown } from "./Breadcrumbs";
import type { CursorStore } from "./cursorPos";

/** How the text and its preview share a tab: the text's share of the room, and whether the preview is under the text
 *  (else beside it). The same for every file, and remembered. */
const SIDE_KEY = "code-side-split";
function useSideSplit() {
  const [at, setAt] = useState<{ share: number; below: boolean }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SIDE_KEY) || "null");
      if (v && typeof v.share === "number") return { share: Math.max(0.15, Math.min(0.85, v.share)), below: !!v.below };
    } catch {
      /* as at first */
    }
    return { share: 0.5, below: false };
  });
  const [dragging, setDragging] = useState(false);
  const keep = (v: { share: number; below: boolean }) => {
    try {
      localStorage.setItem(SIDE_KEY, JSON.stringify(v));
    } catch {
      /* storage blocked */
    }
    return v;
  };
  /** The line between the two is dragged: the text gets the room up to the pointer. */
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const body = e.currentTarget.parentElement;
    if (!body || e.button !== 0) return;
    e.preventDefault();
    const line = e.currentTarget;
    line.setPointerCapture(e.pointerId);
    setDragging(true);
    const move = (ev: PointerEvent) => {
      const r = body.getBoundingClientRect();
      setAt((now) => ({
        ...now,
        share: Math.max(
          0.15,
          Math.min(0.85, now.below ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width),
        ),
      }));
    };
    const up = () => {
      line.removeEventListener("pointermove", move);
      line.removeEventListener("pointerup", up);
      line.removeEventListener("pointercancel", up);
      setDragging(false);
      setAt((now) => keep(now));
    };
    line.addEventListener("pointermove", move);
    line.addEventListener("pointerup", up);
    line.addEventListener("pointercancel", up);
  };
  return {
    ...at,
    dragging,
    drag,
    even: () => setAt((now) => keep({ ...now, share: 0.5 })),
    flip: () => setAt((now) => keep({ ...now, below: !now.below })),
  };
}

/** What the groups need from CodeSpace. */
export interface EditorCtx {
  /** The folder; and a number that changes when files in it did (a page's preview loads again). */
  root: string;
  siteN: number;
  /** Which folder a file is in, and its path there (a project can have several folders; a file of another than the
   *  main one is named with that folder in front, `prefix`). */
  at: (path: string) => { root: string; rel: string; prefix: string };
  /** Shows what a file makes (or stops): a picture or reading text beside its text, a page in a pane of its own. */
  togglePreview: (path: string) => void;
  /** A page's preview went to another page; a picture said how big it is. */
  webAt: (key: string, path: string) => void;
  sized: (path: string, w: number, h: number) => void;
  space: Space;
  docs: Record<string, Doc>;
  editors: Editors | null;
  /** The file the harness is at, and what it's doing there ("editing…"). */
  liveAt: string | null;
  doing: string;
  marks: Map<string, "M" | "A" | "D">;
  originalOf: (path: string) => string | null;
  /** A line to go to once a file is shown, a file whose editor is to get the keyboard, and the files whose changes were jumped to already. */
  want: RefObject<{ path: string; line: number; point: boolean } | null>;
  wantFocus: RefObject<string>;
  diffSeen: RefObject<Set<string>>;
  activate: (path: string) => void;
  close: (path: string) => void;
  pin: (path: string) => void;
  toggleDiff: (path: string) => void;
  focusGroup: (id: string) => void;
  move: (path: string, to: Target) => void;
  closeOthers: (path: string) => void;
  /** A split's boundary after its child `i` is dragged to `at` (0 to 1 along the split), or set back to the middle. */
  resize: (split: string, i: number, at: number) => void;
  evenOut: (split: string, i: number) => void;
  save: (path: string, overwrite?: boolean) => void;
  reload: (path: string) => void;
  keepMine: (path: string) => void;
  drop: (path: string) => void;
  retry: (path: string) => void;
  /** The breadcrumbs: where the cursor is, and opening a file from them (Breadcrumbs.tsx). */
  cursor: CursorStore;
  openAt: (path: string) => void;
}
const DRAG = "application/x-codespace-tab";

export function EditorGroups({ ctx }: { ctx: EditorCtx }) {
  /** The tab being dragged (the panes then show where it can be dropped). */
  const [dragging, setDragging] = useState<string | null>(null);
  /** The edge of the whole area the dragged tab is over. */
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
    <div className="cs-cols">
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
              const path = e.dataTransfer.getData(DRAG);
              e.preventDefault();
              setOuter(null);
              setDragging(null);
              if (path) ctx.move(path, { edge, of: "" });
            }}
          />
        ))}
      {can && outer && <div className={`cs-drop whole ${outer}`} />}
    </div>
  );
}

/** A pane, or a split with its children and a splitter to drag between each two. */
function NodeView({
  ctx,
  node,
  dragging,
  setDragging,
}: {
  ctx: EditorCtx;
  node: Node;
  dragging: string | null;
  setDragging: (path: string | null) => void;
}) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  if (node.kind === "pane") return <GroupView ctx={ctx} group={node} dragging={dragging} setDragging={setDragging} />;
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
              title={t("codeSpace.resizeTip")}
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

function GroupView({
  ctx,
  group,
  dragging,
  setDragging,
}: {
  ctx: EditorCtx;
  group: Group;
  dragging: string | null;
  setDragging: (path: string | null) => void;
}) {
  const { t } = useTranslation("code");
  const { docs, editors, space } = ctx;
  const host = useRef<HTMLDivElement>(null),
    tabsEl = useRef<HTMLDivElement>(null),
    view = useRef<ReturnType<Editors["view"]> | null>(null);
  const [ready, setReady] = useState(false);
  /** Where the dragged tab would land in this group: among the tabs (before which one), or on the editor (which part). */
  const [over, setOver] = useState<Edge | "middle" | null>(null);
  const [before, setBefore] = useState<number | null>(null);
  /** The menu of a tab (a right-click on it). */
  const [menu, setMenu] = useState<{ x: number; y: number; path: string } | null>(null);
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
    doc = active ? docs[active] : undefined,
    tab = group.tabs.find((t) => t.path === active);
  const focused = space.focus === group.id;
  const crumbs = useCrumbsShown();

  useEffect(() => {
    if (!editors || !host.current) return;
    const v = editors.view(host.current);
    view.current = v;
    setReady(true);
    return () => {
      view.current = null;
      v.destroy();
    };
  }, [editors]);
  // The editor shows the tab that's chosen: as it is, or with what changed; at the line asked for.
  const original = active && tab?.diff ? ctx.originalOf(active) : null;
  useEffect(() => {
    const v = view.current;
    if (!v || !editors) return;
    const ok = !!active && docs[active]?.state === "ready" && editors.has(active);
    v.show(ok ? active : null);
    if (!ok || !active) return;
    editors.diff(active, original);
    const w = ctx.want.current;
    if (w && w.path === active) {
      ctx.want.current = null;
      editors.reveal(active, w.line, w.point);
    } else if (original != null && !ctx.diffSeen.current.has(active))
      editors.reveal(active, editors.firstChange(active), false);
    if (original != null) ctx.diffSeen.current.add(active);
    else ctx.diffSeen.current.delete(active);
    if (ctx.wantFocus.current === active) {
      ctx.wantFocus.current = "";
      editors.focus(active);
    }
  }, [active, doc?.state, doc?.head, original, ready, editors]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    tabsEl.current?.querySelector(".cs-tab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, group.tabs.length]);

  /** What the chosen file can be shown as, and whether that is shown beside its text now (an SVG's picture is, unless
   *  switched off; Markdown's reading text when switched on). */
  const kind = active && tab && !tab.at && !tab.web ? previewOf(active) : null;
  const side =
    doc?.state === "ready" && (kind === "svg" || kind === "md") && (tab?.side ?? kind === "svg") ? kind : null;
  const split = useSideSplit();
  const sideText = useMemo(
    () => (side && active && editors ? editors.text(active) : ""),
    [side, active, editors, doc?.rev, doc?.mtime],
  );
  const canDiff = !!active && doc?.state === "ready" && !tab?.at && ctx.originalOf(active) != null;
  const many = group.tabs.length > 1;
  const sameName = (t: Tab) => group.tabs.some((o) => o !== t && nameOf(o) === nameOf(t));
  const nameOf = (t: Tab) => baseName(t.web?.path || t.at?.file || t.path);
  const isTab = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG);
  /** Which part of the editor the pointer is over: an edge (when a group can go there), else the middle. */
  const partAt = (e: React.DragEvent): Edge | "middle" => {
    const r = e.currentTarget.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height;
    const edge: Edge | null = x < 0.22 ? "left" : x > 0.78 ? "right" : y > 0.7 ? "down" : y < 0.22 ? "up" : null;
    return edge && dragging != null && canSplit(space, dragging, group.id) ? edge : "middle"; // (a pane's only tab has nothing to split off)
  };
  const dropped = (e: React.DragEvent, to: Target) => {
    const path = e.dataTransfer.getData(DRAG);
    e.preventDefault();
    setOver(null);
    setBefore(null);
    setDragging(null);
    if (path) ctx.move(path, to);
  };

  return (
    <section
      className={`cs-group${focused ? " focused" : ""}`}
      aria-label={t("editorGroups.aria")}
      onMouseDownCapture={() => {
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
          {group.tabs.map((tb, i) => {
            const d = docs[tb.path],
              { Icon, tint } = fileKind(nameOf(tb)),
              isLive = ctx.liveAt === tb.path,
              mark = tb.at ? undefined : ctx.marks.get(tb.path);
            return (
              <div
                key={tb.path}
                role="tab"
                tabIndex={0}
                aria-selected={tb.path === active}
                draggable
                title={
                  tb.web
                    ? t("editorGroups.tab.webTip", { path: tb.web.path })
                    : tb.at
                      ? [tb.at.file, t("editorGroups.tab.commitTip", { commit: tb.at.short }), tb.at.subject]
                          .filter(Boolean)
                          .join("\n")
                      : tb.preview
                        ? `${tb.path}\n${t("editorGroups.tab.previewTip")}`
                        : tb.path
                }
                className={`cs-tab${tb.path === active ? " on" : ""}${tb.preview ? " preview" : ""}${d?.dirty ? " dirty" : ""}${isLive ? " live" : ""}${d?.gone ? " gone" : ""}${mark ? ` git-${mark}` : ""}${before === i ? " drop-before" : ""}${dragging === tb.path ? " dragged" : ""}`}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG, tb.path);
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(tb.path);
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
                  if (e.button === 1) ctx.close(tb.path);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({
                    x: Math.min(e.clientX, window.innerWidth - 224),
                    y: Math.min(e.clientY, window.innerHeight - 190),
                    path: tb.path,
                  });
                }}
                onClick={() => {
                  ctx.wantFocus.current = tb.path;
                  ctx.activate(tb.path);
                  if (tb.path === active) editors?.focus(tb.path);
                }}
                onDoubleClick={() => ctx.pin(tb.path)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    ctx.activate(tb.path);
                  }
                }}
              >
                {tb.web ? (
                  <AppWindow className="cs-ico t-fn" />
                ) : tb.at ? (
                  <GitCommitHorizontal className="cs-ico" />
                ) : (
                  <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
                )}
                <span className="cs-tab-name">{nameOf(tb)}</span>
                {tb.web ? (
                  <small>{t("editorGroups.tab.web")}</small>
                ) : tb.at ? (
                  <small>{tb.at.short}</small>
                ) : (
                  sameName(tb) &&
                  dirName(tb.path) && <small>{baseName(dirName(tb.path)).replace(/^\[(.*)\]$/, "$1")}</small>
                )}
                {isLive && (
                  <span className="cs-doing">
                    <i />
                    {ctx.doing}
                  </span>
                )}
                <button
                  type="button"
                  className="icon-btn cs-tab-x"
                  tabIndex={-1}
                  title={t("common:actions.close")}
                  onClick={(e) => {
                    e.stopPropagation();
                    ctx.close(tb.path);
                  }}
                >
                  <X />
                  <i />
                </button>
              </div>
            );
          })}
          {before === group.tabs.length && <i className="cs-drop-end" />}
        </div>
        <div className="cs-tabtools">
          {kind && (
            <button
              type="button"
              className={`icon-btn cs-preview-btn${side ? " on" : ""}`}
              aria-pressed={kind === "html" ? undefined : !!side}
              onClick={() => active && ctx.togglePreview(active)}
              title={
                kind === "html"
                  ? t("editorGroups.preview.openTip")
                  : side
                    ? t("editorGroups.preview.hideTip")
                    : t("editorGroups.preview.showTip")
              }
            >
              <AppWindow />
            </button>
          )}
          {side && (
            <button
              type="button"
              className="icon-btn"
              onClick={split.flip}
              title={split.below ? t("editorGroups.preview.rightTip") : t("editorGroups.preview.belowTip")}
            >
              {split.below ? <PanelRight /> : <PanelBottom />}
            </button>
          )}
          {!tab?.at && !tab?.web && doc?.state !== "image" && (
            <button
              type="button"
              className={`icon-btn${tab?.diff && canDiff ? " on" : ""}`}
              disabled={!canDiff}
              aria-pressed={!!tab?.diff && canDiff}
              onClick={() => active && ctx.toggleDiff(active)}
              title={
                !canDiff
                  ? t("editorGroups.diff.noneTip")
                  : tab?.diff
                    ? t("editorGroups.diff.hideTip")
                    : t("editorGroups.diff.showTip")
              }
            >
              <FileDiff />
            </button>
          )}
          {!tab?.web && doc?.state !== "image" && (
            <button
              type="button"
              className="icon-btn"
              disabled={doc?.state !== "ready"}
              title={t("editorGroups.findTip")}
              onClick={() => active && editors?.find(active)}
            >
              <Search />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            disabled={!many || !active}
            onClick={() => active && ctx.move(active, { edge: "right", of: group.id })}
            title={!many ? t("editorGroups.split.needTip") : t("editorGroups.split.right")}
          >
            <Columns2 />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!many || !active}
            onClick={() => active && ctx.move(active, { edge: "down", of: group.id })}
            title={!many ? t("editorGroups.split.needTip") : t("editorGroups.split.down")}
          >
            <Rows2 />
          </button>
        </div>
      </div>
      {doc?.state === "ready" && doc.gone && (
        <div className="cs-bar warn">
          <TriangleAlert />
          <span>{t("editorGroups.gone.text")}</span>
          <button type="button" className="btn small" onClick={() => active && ctx.save(active, true)}>
            {t("editorGroups.gone.save")}
          </button>
          <button type="button" className="btn small" onClick={() => active && ctx.drop(active)}>
            {t("common:actions.close")}
          </button>
        </div>
      )}
      {doc?.state === "ready" && !doc.gone && doc.stale && (
        <div className="cs-bar warn">
          <TriangleAlert />
          <span>{t("editorGroups.stale.text")}</span>
          <button
            type="button"
            className="btn small"
            title={t("editorGroups.reloadTip")}
            onClick={() => active && ctx.reload(active)}
          >
            {t("editorGroups.reload")}
          </button>
          <button
            type="button"
            className="btn small"
            title={t("editorGroups.stale.keepTip")}
            onClick={() => active && ctx.keepMine(active)}
          >
            {t("editorGroups.stale.keep")}
          </button>
        </div>
      )}
      {doc?.state === "ready" && !doc.gone && !doc.stale && doc.conflict && (
        <div className="cs-bar warn">
          <TriangleAlert />
          <span>{t("editorGroups.conflict.text")}</span>
          <button
            type="button"
            className="btn small"
            title={t("editorGroups.conflict.overwriteTip")}
            onClick={() => active && ctx.save(active, true)}
          >
            {t("editorGroups.conflict.overwrite")}
          </button>
          <button
            type="button"
            className="btn small"
            title={t("editorGroups.reloadTip")}
            onClick={() => active && ctx.reload(active)}
          >
            {t("editorGroups.reload")}
          </button>
        </div>
      )}
      {tab?.at && doc?.state === "ready" && (
        <div className="cs-bar">
          <GitCommitHorizontal />
          <span>
            {tab.at.subject ? (
              <Trans
                t={t}
                i18nKey="editorGroups.commitBarSubject"
                values={{ commit: tab.at.short, subject: tab.at.subject }}
                components={{ b: <b /> }}
              />
            ) : (
              <Trans
                t={t}
                i18nKey="editorGroups.commitBar"
                values={{ commit: tab.at.short }}
                components={{ b: <b /> }}
              />
            )}
          </span>
        </div>
      )}
      {crumbs && active && editors && !tab?.at && !tab?.web && doc?.state === "ready" && (
        <Breadcrumbs
          path={active}
          at={ctx.at(active)}
          editors={editors}
          cursor={ctx.cursor}
          rev={doc.rev ?? doc.mtime}
          lsp={editors.lspInfo(active)?.state}
          open={ctx.openAt}
        />
      )}
      <div
        className={`cs-body${side ? ` with-side${split.below ? " below" : ""}${split.dragging ? " sizing" : ""}` : ""}`}
        style={side ? ({ "--cs-text-share": `${(split.share * 100).toFixed(2)}%` } as React.CSSProperties) : undefined}
      >
        <div className="cs-host" ref={host} hidden={doc?.state !== "ready"} />
        {side && (
          <div
            className={`cs-split${split.below ? " flat" : ""}${split.dragging ? " on" : ""}`}
            role="separator"
            aria-orientation={split.below ? "horizontal" : "vertical"}
            title={t("codeSpace.resizeTip")}
            onPointerDown={split.drag}
            onDoubleClick={split.even}
          />
        )}
        {side === "svg" && <SvgSide text={sideText} name={nameOf(tab!)} />}
        {side === "md" && <MarkdownSide text={sideText} />}
        {doc?.state === "image" && active && (
          <ImageView
            root={ctx.at(active).root}
            path={ctx.at(active).rel}
            v={doc.mtime}
            onSize={(w, h) => ctx.sized(active, w, h)}
          />
        )}
        {group.tabs
          .filter((t) => t.web)
          .map((t) => (
            <div key={t.path} className="cs-web-wrap" hidden={t.path !== active}>
              <WebView
                root={ctx.at(t.web!.path).root}
                path={ctx.at(t.web!.path).rel}
                n={ctx.siteN}
                onPath={(p0) => {
                  const p = ctx.at(t.web!.path).prefix + p0;
                  ctx.webAt(t.path, p);
                }}
              />
            </div>
          ))}
        {doc?.state === "loading" && (
          <div className="cs-none">
            <LoaderCircle className="spin" /> {t("editorGroups.loading")}
          </div>
        )}
        {doc?.state === "error" && (
          <div className="cs-none warn">
            <TriangleAlert />
            <span>{doc.error}</span>
            <button type="button" className="btn small" onClick={() => active && ctx.retry(active)}>
              <RefreshCw /> {t("common:actions.tryAgain")}
            </button>
          </div>
        )}
        {doc?.state === "binary" && (
          <div className="cs-none">
            <span>
              {doc.size
                ? t("editorGroups.binarySize", { name: nameOf(tab!), size: fmtSize(doc.size) })
                : t("editorGroups.binary", { name: nameOf(tab!) })}
            </span>
          </div>
        )}
        {doc?.state === "big" && (
          <div className="cs-none">
            <span>{t("editorGroups.big", { name: nameOf(tab!), size: fmtSize(doc.size) })}</span>
          </div>
        )}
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
      {menu &&
        createPortal(
          <div className="menu cs-ctx" style={{ left: menu.x, top: menu.y }} role="menu">
            {(
              [
                [
                  Columns2,
                  t("editorGroups.split.right"),
                  () => ctx.move(menu.path, { edge: "right", of: group.id }),
                  !many,
                ],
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
        )}
    </section>
  );
}
