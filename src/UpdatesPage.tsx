// Settings → Updates, the trip planner's: the version that runs, whether a newer one is out (Update now, Check now),
// the automatic check, and the update log: every version up to this one on a timeline, newest first, each folding out.
// After an update it opens here once, says from which version, and marks what's new. Installing itself is followed by
// src/updates.ts, so it goes on (and the page reloads into the new version) when Settings is closed meanwhile.
import { useEffect, useState } from "react";
import { ChevronDown, Download, ExternalLink, LoaderCircle, RefreshCw, Sparkles, TriangleAlert } from "lucide-react";
import changelog from "virtual:changelog";
import { compareVersions, type Change, type Release } from "../shared/update";
import { Trans, useTranslation } from "react-i18next";
import { checkNow, installUpdate, seenNews, setAuto, useUpdates } from "./updates";
import { formatDateTime } from "./i18n/format";

const RELEASES = "https://github.com/notetuwu/archmarshal/releases";
const time = (ms: number) => formatDateTime(ms, { weekday: "short", hour: "2-digit", minute: "2-digit" });
const date = (iso: string) =>
  iso
    ? formatDateTime(new Date(`${iso}T00:00:00Z`), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "";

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

/** One change: its introduction and its points, under their small headings. */
const Points = ({ c }: { c: Change }) => (
  <>
    {c.intro && <p>{c.intro}</p>}
    {c.groups.map((g, k) => (
      <div key={k}>
        {g.head && <h5>{g.head}</h5>}
        <ul>
          {g.points.map((p, n) => (
            <li key={n}>{p}</li>
          ))}
        </ul>
      </div>
    ))}
  </>
);

/** The update log: newest first; those new since the update (else the newest) start unfolded. */
function UpdateLog({ version, from }: { version: string; from: string | null }) {
  const { t } = useTranslation("settings");
  const all = changelog as Release[];
  const isNew = (v: string) =>
    from !== null && (from ? compareVersions(v, from) > 0 && compareVersions(v, version) <= 0 : v === version);
  const fresh = all.filter((r) => isNew(r.version));
  const [open, setOpen] = useState<Set<string>>(
    () => new Set((fresh.length ? fresh : all.slice(0, 1)).map((r) => r.version)),
  );
  const allOpen = all.length > 0 && all.every((r) => open.has(r.version));
  const toggle = (v: string, on: boolean) =>
    setOpen((o) => {
      const n = new Set(o);
      if (on) n.add(v);
      else n.delete(v);
      return n;
    });
  return (
    <div className="box log-card">
      <div className="log-bar">
        <b>{t("updates.log")}</b>
        {all.length > 0 && (
          <>
            <span className="muted small">{t("updates.versions", { count: all.length })}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => setOpen(allOpen ? new Set() : new Set(all.map((r) => r.version)))}
            >
              {allOpen ? t("updates.collapseAll") : t("updates.expandAll")}
            </button>
          </>
        )}
      </div>
      {!all.length ? (
        <p className="muted">
          {t("updates.noHistory")}{" "}
          <a className="link-btn" href={RELEASES} target="_blank" rel="noreferrer">
            {t("updates.releasesOnGitHub")} <ExternalLink />
          </a>
        </p>
      ) : (
        <ol className="log">
          {all.map((r) => {
            const one = r.changes.length === 1,
              mark = `${isNew(r.version) ? " new" : ""}${r.version === version ? " current" : ""}`;
            const head = (
              <span className="log-head">
                <span className="log-top">
                  <span className="log-version">{r.version}</span>
                  {isNew(r.version) && <span className="log-badge new">{t("updates.new")}</span>}
                  {r.version === version && <span className="log-badge">{t("installed")}</span>}
                  <span className="log-date">{date(r.date)}</span>
                </span>
                <span className="log-title">
                  {r.changes[0]?.subject || t("updates.smallFixes")}
                  {r.changes.length > 1 && (
                    <span className="muted"> {t("updates.more", { count: r.changes.length - 1 })}</span>
                  )}
                </span>
              </span>
            );
            // (A single change is already named in the head: with nothing more to it, there's nothing to fold out.)
            const more = !one ? r.changes.length > 0 : !!(r.changes[0].intro || r.changes[0].groups.length);
            return (
              <li key={r.version} className={`log-item${mark}`}>
                {more ? (
                  <details
                    open={open.has(r.version)}
                    onToggle={(e) => {
                      const on = (e.currentTarget as HTMLDetailsElement).open;
                      if (on !== open.has(r.version)) toggle(r.version, on);
                    }}
                  >
                    <summary>
                      {head}
                      <ChevronDown className="log-chev" />
                    </summary>
                    <div className="log-body">
                      {r.changes.map((c, i) => (
                        <div key={i}>
                          {!one && <h4>{c.subject}</h4>}
                          <Points c={c} />
                        </div>
                      ))}
                    </div>
                  </details>
                ) : (
                  <div className="log-plain">{head}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
