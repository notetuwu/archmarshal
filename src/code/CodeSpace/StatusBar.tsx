// The status bar under the open files: the file's path, a picture's size, where the cursor is, the language server,
// inline AI, formatting, the language, saved or not, and follow.
import { useTranslation } from "react-i18next";
import { Locate, LocateFixed, LocateOff } from "lucide-react";
import { fmtSize } from "../files";
import { CursorPos } from "../cursorPos";
import { AiStatus } from "../ext/inlineAi/AiStatus";
import { FormatStatus } from "../ext/format/FormatStatus";
import { formattedBy } from "../ext/format/store";
import type { Core } from "./core";
import { LspStatus } from "./LspStatus";

export function StatusBar({ c }: { c: Core }) {
  const { t } = useTranslation("code");
  const {
    active,
    docs,
    lspN,
    editors,
    activeTab,
    cursorAt,
    isHidden,
    where,
    say,
    withKey,
    follow,
    paused,
    toggleFollow,
  } = c;
  const doc = active ? docs[active] : undefined;
  void lspN;
  const lspInfo = active && editors && doc?.state === "ready" && !doc.readOnly ? editors.lspInfo(active) : null;
  const shownPath = activeTab?.web ? activeTab.web.path : activeTab?.at?.file || active || "";
  return (
    <div className="cs-status">
      <span className="cs-status-path" title={shownPath}>
        {(activeTab?.web?.site ? [shownPath] : shownPath.split("/")).map((part, i, all) => (
          <span key={i}>
            {part}
            {i < all.length - 1 && <i>/</i>}
          </span>
        ))}
        {activeTab?.at && <span className="cs-status-at"> @ {activeTab.at.short}</span>}
      </span>
      {doc?.state === "image" && (
        <>
          {doc.dims && (
            <span title={t("codeSpace.status.sizeTip")}>
              {doc.dims.w} × {doc.dims.h}
            </span>
          )}
          <span>{fmtSize(doc.size)}</span>
        </>
      )}
      {doc?.state === "web" && !activeTab?.web?.site && <span>{t("codeSpace.status.preview")}</span>}
      {doc?.state === "ready" && (
        <>
          <CursorPos store={cursorAt} path={active} />
          {lspInfo && (
            <LspStatus
              info={lspInfo}
              onInstall={() => editors?.lspInstall(active!)}
              onRestart={() => editors?.lspRestart(active!)}
            />
          )}
          {!doc.readOnly && <AiStatus kept={!!active && !!isHidden?.(where(active).rel)} say={say} />}
          {!doc.readOnly && active && (
            <FormatStatus path={active} at={where(active)} editors={editors} lsp={lspInfo} say={say} />
          )}
          <span>{doc.lang || t("codeSpace.status.plainText")}</span>
          {doc.readOnly ? (
            <span title={t("codeSpace.status.readOnlyTip")}>{t("codeSpace.status.readOnly")}</span>
          ) : (
            <span
              className={`cs-saved${doc.dirty ? " dirty" : ""}`}
              title={
                [doc.dirty ? withKey(t("codeSpace.status.unsavedTip"), "code.save") : "", formattedBy(active!)]
                  .filter(Boolean)
                  .join("\n") || undefined
              }
            >
              {doc.saving
                ? t("codeSpace.status.saving")
                : doc.dirty
                  ? t("codeSpace.status.unsaved")
                  : t("codeSpace.status.saved")}
            </span>
          )}
        </>
      )}
      <button
        type="button"
        className={`cs-status-follow${follow ? (paused ? " paused" : " on") : ""}`}
        onClick={toggleFollow}
        title={
          !follow
            ? t("codeSpace.follow.startTip")
            : paused
              ? t("codeSpace.follow.resumeTip")
              : t("codeSpace.follow.stopTip")
        }
      >
        {!follow ? <LocateOff /> : paused ? <Locate /> : <LocateFixed />}
        {!follow ? t("codeSpace.follow.off") : paused ? t("codeSpace.follow.paused") : t("codeSpace.follow.on")}
      </button>
    </div>
  );
}
