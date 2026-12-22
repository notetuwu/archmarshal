// One group of tabs: its tabs and their buttons, the notes over its editor, the breadcrumbs, and its body with its own
// editor, which shows the chosen tab (as it is or with what changed, at the line asked for).
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Editors } from "../cm";
import { previewOf } from "../files";
import { canSplit, type Edge, type Group, type Target } from "../space";
import { Breadcrumbs, useCrumbsShown } from "../Breadcrumbs";
import { DRAG, type EditorCtx } from "./types";
import { useSideSplit } from "./useSideSplit";
import { TabStrip } from "./TabStrip";
import { TabTools } from "./TabTools";
import { GroupBars } from "./GroupBars";
import { GroupBody } from "./GroupBody";
import { TabMenu, type MenuAt } from "./TabMenu";

export function GroupView({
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
  const [menu, setMenu] = useState<MenuAt | null>(null);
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
        <TabStrip
          ctx={ctx}
          group={group}
          tabsEl={tabsEl}
          before={before}
          setBefore={setBefore}
          dragging={dragging}
          setDragging={setDragging}
          dropped={dropped}
          setMenu={setMenu}
        />
        <TabTools
          ctx={ctx}
          group={group}
          active={active}
          tab={tab}
          doc={doc}
          kind={kind}
          side={side}
          split={split}
          canDiff={canDiff}
          many={many}
        />
      </div>
      <GroupBars ctx={ctx} active={active} tab={tab} doc={doc} />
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
      <GroupBody
        ctx={ctx}
        group={group}
        host={host}
        active={active}
        tab={tab}
        doc={doc}
        side={side}
        split={split}
        sideText={sideText}
        dragging={dragging}
        over={over}
        setOver={setOver}
        partAt={partAt}
        dropped={dropped}
      />
      {menu && <TabMenu ctx={ctx} group={group} menu={menu} setMenu={setMenu} />}
    </section>
  );
}
