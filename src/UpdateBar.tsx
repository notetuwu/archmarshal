// The bar at the top when a new version is out, the trip planner's: Update now (or Download, where this copy can't
// change itself), what's new in it, and Later (this version's bar stays away). While it installs, the bar says how far
// it is, and the page reloads into the new version once that answers (src/updates.ts), whatever is open.
import { Download, ExternalLink, LoaderCircle, TriangleAlert } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { dismiss, installUpdate, useUpdates } from "./updates";
import { formatNumber } from "./i18n/format";

const mb = (n: number) => formatNumber(Math.round(n / 1e6), { style: "unit", unit: "megabyte" });

export function UpdateBar({ brand }: { brand: string }) {
  const { t } = useTranslation("settings");
  const { state, follow, error, dismissed } = useUpdates();
  const info = state?.info,
    st = state?.status;
  if (!state?.packaged) return null;
  const notes = info?.notesUrl && (
    <a className="link-btn" href={info.notesUrl} target="_blank" rel="noreferrer">
      {t("updates.whatsNew")} <ExternalLink />
    </a>
  );

  if (follow === "busy" && st?.phase === "downloading") {
    return (
      <div className="update-bar" role="status">
        <LoaderCircle className="spin" />
        <span>
          {st.total
            ? t("updates.downloadingOf", {
                brand,
                version: info?.latest,
                received: mb(st.received),
                total: mb(st.total),
              })
            : t("updates.downloading", { brand, version: info?.latest, received: mb(st.received) })}
        </span>
        {st.total > 0 && (
          <i className="update-track">
            <em style={{ width: `${Math.min(100, (st.received / st.total) * 100)}%` }} />
          </i>
        )}
      </div>
    );
  }
  if (follow === "busy" || follow === "restarting")
    return (
      <div className="update-bar" role="status">
        <LoaderCircle className="spin" />
        <span>{t("updates.installing", { brand, version: info?.latest })}</span>
      </div>
    );
  if (follow === "slow")
    return (
      <div className="update-bar warn" role="alert">
        <TriangleAlert />
        <span>{t("updates.slow", { brand })}</span>
      </div>
    );
  if (st?.phase === "error") {
    return (
      <div className="update-bar warn" role="alert">
        <TriangleAlert />
        <span>{t("updates.failed", { error: st.error })}</span>
        {info?.notesUrl && (
          <a className="link-btn" href={info.notesUrl} target="_blank" rel="noreferrer">
            {t("updates.downloadInstead")} <ExternalLink />
          </a>
        )}
      </div>
    );
  }
  if (!info?.newer || dismissed === info.latest) return null;
  const auto = info.mode !== "manual";
  return (
    <div className="update-bar">
      <span>
        <Trans
          t={t}
          i18nKey="updates.bar"
          values={{ brand, version: info.latest, current: info.current }}
          components={{ b: <b /> }}
        />
      </span>
      {auto ? (
        <button type="button" className="btn primary small" onClick={() => void installUpdate()}>
          <Download /> {t("updates.updateNow")}
        </button>
      ) : (
        <a className="btn primary small" href={info.notesUrl} target="_blank" rel="noreferrer">
          <Download /> {t("updates.download")}
        </a>
      )}
      {notes}
      <button type="button" className="link-btn" onClick={() => dismiss(info.latest)}>
        {t("updates.later")}
      </button>
      {error && (
        <span className="update-bar-err">
          <TriangleAlert /> {error}
        </span>
      )}
    </div>
  );
}
