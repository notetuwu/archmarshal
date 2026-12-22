// One tab of a group: its icon and name (with its folder when another tab has the same name), what the chat is doing
// there, and its close button. It's dragged to move it, middle-clicked to close it, right-clicked for its menu.
import { useTranslation } from "react-i18next";
import { AppWindow, Globe, GitCommitHorizontal, X } from "lucide-react";
import { baseName, dirName, fileKind } from "../files";
import type { Tab } from "../space";
import { DRAG, isTab, nameOf, type EditorCtx } from "./types";
import type { MenuAt } from "./TabMenu";

export function TabItem({
  ctx,
  tb,
  i,
  active,
  before,
  setBefore,
  dragging,
  setDragging,
  sameName,
  setMenu,
}: {
  ctx: EditorCtx;
  tb: Tab;
  i: number;
  active: string | null;
  before: number | null;
  setBefore: (n: number | null) => void;
  dragging: string | null;
  setDragging: (path: string | null) => void;
  /** Another tab of the group has the same name (this one shows its folder too). */
  sameName: boolean;
  setMenu: (m: MenuAt) => void;
}) {
  const { t } = useTranslation("code");
  const { docs, editors } = ctx;
  const d = docs[tb.path],
    { Icon, tint } = fileKind(nameOf(tb)),
    isLive = ctx.liveAt === tb.path,
    mark = tb.at ? undefined : ctx.marks.get(tb.path);
  return (
    <div
      role="tab"
      tabIndex={0}
      aria-selected={tb.path === active}
      draggable
      title={
        tb.web?.site
          ? tb.web.path || nameOf(tb)
          : tb.web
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
        setMenu({ x: e.clientX, y: e.clientY, path: tb.path });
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
      {tb.web?.site ? (
        <Globe className="cs-ico" />
      ) : tb.web ? (
        <AppWindow className="cs-ico t-fn" />
      ) : tb.at ? (
        <GitCommitHorizontal className="cs-ico" />
      ) : (
        <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
      )}
      <span className="cs-tab-name">{nameOf(tb)}</span>
      {tb.web?.site ? null : tb.web ? (
        <small>{t("editorGroups.tab.web")}</small>
      ) : tb.at ? (
        <small>{tb.at.short}</small>
      ) : (
        sameName && dirName(tb.path) && <small>{baseName(dirName(tb.path)).replace(/^\[(.*)\]$/, "$1")}</small>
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
}
