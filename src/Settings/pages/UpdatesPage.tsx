// Settings → Updates, the trip planner's: the version that runs, whether a newer one is out (Update now, Check now),
// the automatic check, and the update log: every version up to this one on a timeline, newest first, each folding out.
// After an update it opens here once, says from which version, and marks what's new. Installing itself is followed by
// src/updates.ts, so it goes on (and the page reloads into the new version) when Settings is closed meanwhile.
import { useEffect, useState } from "react";
import { Download, ExternalLink, LoaderCircle, RefreshCw, Sparkles, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { checkNow, installUpdate, seenNews, setAuto, useUpdates } from "../../updates";
import { formatDateTime } from "../../i18n/format";
import { RELEASES, UpdateLog } from "./UpdateLog";

const time = (ms: number) => formatDateTime(ms, { weekday: "short", hour: "2-digit", minute: "2-digit" });

export function UpdatesPage({ brand }: { brand: string }) {
  const { t } = useTranslation("settings");
  const { state: s, follow, checking, error } = useUpdates();
  // (What an update brought is shown while this page is open, and only this once: the server is told at once.)
  const [from] = useState(() => s?.updatedFrom ?? null);
  useEffect(() => {
    if (from !== null) seenNews();
  }, [from]);
  const info = s?.info,
    st = s?.status,
    version = s?.version || "";
  const waiting = !!s && s.waitUntil > Date.now(),
    busy = follow !== "idle";
  const auto = !!info?.newer && info.mode !== "manual";

  const status = !s ? (
    <>
      <span className="state" /> {t("updates.loading")}
    </>
  ) : !s.packaged ? (
    <>
      <span className="state down" /> {t("updates.notPackaged")}
    </>
  ) : checking ? (
    <>
      <span className="state" /> {t("updates.checking")}
    </>
  ) : s.error ? (
    <>
      <span className="state down" /> {t("updates.checkFailed", { error: s.error })}
    </>
  ) : info?.newer ? (
    <>
      <span className="state up" /> <span>{t("updates.available", { brand, version: info.latest })}</span>
    </>
  ) : info ? (
    <>
      <span className="state up" /> {t("updates.upToDate")}
    </>
  ) : (
    <>
      <span className="state" /> {t("status.notChecked")}
    </>
  );

  return (
    <>
      <p className="lead">{t("updates.lead")}</p>
      {from !== null && (
        <div className="log-hero">
          <span className="log-hero-icon">
            <Sparkles />
          </span>
          <div>
            <b>{t("updates.updatedTo", { version })}</b>
            <div className="muted small">{from ? t("updates.hadFrom", { version: from }) : t("updates.newMarked")}</div>
          </div>
        </div>
      )}
      <div className="box upd-box">
        <div className="upd-row">
          <div>
            <b>{t("updates.version")}</b>
            <div className="muted small">{t("updates.youHave", { brand, version })}</div>
          </div>
          <a className="btn small" href={RELEASES} target="_blank" rel="noreferrer">
            {t("updates.allReleases")} <ExternalLink />
          </a>
        </div>
        <div className="upd-row">
          <div>
            <b className="upd-status">{status}</b>
            <div className="muted small">
              {[
                info?.checkedAt ? t("updates.lastChecked", { time: time(info.checkedAt) }) : "",
                waiting ? t("updates.nextCheck", { time: time(s!.waitUntil) }) : "",
              ]
                .filter(Boolean)
                .join(" ")}
            </div>
          </div>
          <div className="upd-acts">
            {info?.newer &&
              (auto ? (
                <button
                  type="button"
                  className="btn primary small"
                  disabled={busy}
                  onClick={() => void installUpdate()}
                >
                  {busy ? <LoaderCircle className="spin" /> : <Download />}{" "}
                  {busy ? t("updates.updating") : t("updates.updateNow")}
                </button>
              ) : (
                <a className="btn primary small" href={info.notesUrl} target="_blank" rel="noreferrer">
                  <Download /> {t("updates.download")}
                </a>
              ))}
            {s?.packaged && (
              <button
                type="button"
                className="btn small"
                disabled={checking || waiting || busy}
                onClick={() => void checkNow()}
              >
                <RefreshCw className={checking ? "spin" : ""} /> {t("updates.checkNow")}
              </button>
            )}
          </div>
        </div>
        {st?.phase === "error" && (
          <div className="msg-error">
            <TriangleAlert /> {t("updates.failed", { error: st.error })}
          </div>
        )}
        {error && (
          <div className="msg-error">
            <TriangleAlert /> {error}
          </div>
        )}
        {s?.packaged && (
          <div className="upd-row">
            <div>
              <label className="check">
                <input type="checkbox" checked={s.auto} onChange={(e) => void setAuto(e.target.checked)} />{" "}
                <b>{t("updates.auto")}</b>
              </label>
              <div className="muted small">{t("updates.autoHint")}</div>
            </div>
          </div>
        )}
      </div>
      <p className="muted small">{t("updates.restartNote", { brand })}</p>
      <UpdateLog version={version} from={from} />
    </>
  );
}
