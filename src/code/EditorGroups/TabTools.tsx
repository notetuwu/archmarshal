// The buttons at the right of a group's tabs: the preview, where it goes, what changed, find, and splitting.
import { useTranslation } from "react-i18next";
import { AppWindow, Columns2, FileDiff, Globe, PanelBottom, PanelRight, Rows2, Search } from "lucide-react";
import type { Doc, Group, Tab } from "../space";
import type { EditorCtx } from "./types";
import type { useSideSplit } from "./useSideSplit";

export function TabTools({
  ctx,
  group,
  active,
  tab,
  doc,
  kind,
  side,
  split,
  canDiff,
  many,
}: {
  ctx: EditorCtx;
  group: Group;
  active: string | null;
  tab: Tab | undefined;
  doc: Doc | undefined;
  /** What the chosen file can be shown as, and what's shown beside its text now. */
  kind: string | null;
  side: "svg" | "md" | null;
  split: ReturnType<typeof useSideSplit>;
  canDiff: boolean;
  many: boolean;
}) {
  const { t } = useTranslation("code");
  const { editors } = ctx;
  return (
    <div className="cs-tabtools">
      <button type="button" className="icon-btn" title={t("site.open")} onClick={() => ctx.openSite()}>
        <Globe />
      </button>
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
  );
}
