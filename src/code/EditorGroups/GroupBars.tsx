// The notes over a group's editor: the file was deleted, changed on disk, or changed under unsaved edits; or the tab
// shows the file as a commit had it.
import { Trans, useTranslation } from "react-i18next";
import { GitCommitHorizontal, TriangleAlert } from "lucide-react";
import type { Doc, Tab } from "../space";
import type { EditorCtx } from "./types";

export function GroupBars({
  ctx,
  active,
  tab,
  doc,
}: {
  ctx: EditorCtx;
  active: string | null;
  tab: Tab | undefined;
  doc: Doc | undefined;
}) {
  const { t } = useTranslation("code");
  return (
    <>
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
    </>
  );
}
