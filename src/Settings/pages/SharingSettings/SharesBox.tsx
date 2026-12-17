// Settings → Sharing, the list of shares: each one's folder, who and what they may do, what they uploaded today,
// and Remove.
import { useTranslation } from "react-i18next";
import { LoaderCircle, Trash2 } from "lucide-react";
import { formatList } from "../../../i18n/format";
import { fmtSize, type SharesState } from "../../../drive/api";

export function SharesBox({
  shared,
  remove,
  resetUploads,
}: {
  shared: SharesState | null;
  remove: (id: string) => void;
  resetUploads: (email: string) => void;
}) {
  const { t } = useTranslation("share");
  return (
    <>
      <h2>{t("settings.shared")}</h2>
      <div className="box">
        <div className="rows">
          {shared === null ? (
            <p className="muted small">
              <LoaderCircle className="spin" />
            </p>
          ) : (
            <>
              {shared.shares.map((s) => (
                <div className="src" key={s.id}>
                  <b>{s.name}</b>
                  <span className="row end">
                    <button
                      type="button"
                      className="icon-btn"
                      title={t("props.removeTip", { email: s.email })}
                      onClick={() => void remove(s.id)}
                    >
                      <Trash2 />
                    </button>
                  </span>
                  <small>
                    {s.email} · {s.role === "upload" ? t("roleUpload") : t("roleView")}
                    {s.may?.length
                      ? ` + ${formatList(s.may.map((p) => (p === "delete" ? t("people.mayDelete") : p === "rename" ? t("people.mayRename") : p === "move" ? t("people.mayMove") : t("people.mayMkdir"))))}`
                      : ""}
                    {s.problem ? (
                      <>
                        {" "}
                        ·{" "}
                        <span className="warn" title={t("settings.goneTip", { problem: s.problem })}>
                          {t("settings.gone")}
                        </span>
                      </>
                    ) : null}
                    {/* (What they uploaded over the last day, and a reset of the day's limit.) */}
                    {shared.uploads?.[s.email] && (
                      <>
                        {" "}
                        ·{" "}
                        {t("settings.uploadedToday", {
                          count: shared.uploads[s.email].files,
                          size: fmtSize(shared.uploads[s.email].bytes),
                        })}{" "}
                        <button
                          type="button"
                          className="link-btn"
                          title={t("settings.resetUploadsTip", { email: s.email })}
                          onClick={() => void resetUploads(s.email)}
                        >
                          {t("settings.resetUploads")}
                        </button>
                      </>
                    )}
                  </small>
                </div>
              ))}
              {!shared.shares.length && (
                <div className="src">
                  {shared.damaged ? (
                    <span className="warn">{t("settings.damaged")}</span>
                  ) : (
                    <span className="muted">{t("settings.none")}</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
