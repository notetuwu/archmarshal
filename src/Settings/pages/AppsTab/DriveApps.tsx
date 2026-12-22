// The apps kept in the person's drives, their own and those shared with them (server/src/apps/drive_apps): installed or
// brought up to date from there. In Settings → Apps, and at the first start without AI (src/FirstStart.tsx).
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, RefreshCw, RotateCw, TriangleAlert } from "lucide-react";
import type { AppJob, DriveApp } from "../../../../shared/types";
import { api, post } from "../../../api";
import { askConfirm } from "../../../Ask";
import { fmtSize } from "../../../drive/api";
import { AppIcon } from "../../../icons";
import { serverSettingsChanged } from "../../../ownSettings";

interface Found {
  apps: DriveApp[];
  problems: string[];
}
/** `onChanged`: one was installed. `again`: counted up when a drive was added, to look anew. */
export function DriveApps({ onChanged, again = 0 }: { onChanged: () => void; again?: number }) {
  const { t } = useTranslation("settings");
  const [found, setFound] = useState<Found | null>(null),
    [looking, setLooking] = useState(false),
    [note, setNote] = useState("");
  const load = useCallback(async (fresh: boolean) => {
    if (fresh) setLooking(true);
    await api<Found>(`/api/apps/drive${fresh ? "?fresh=1" : ""}`).then(setFound, () => {});
    setLooking(false);
  }, []);
  useEffect(() => void load(true), [load, again]);
  const busy = !!found?.apps.some((a) => a.job && !a.job.done);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  // While one installs: look every second; when it's done, the list of apps is read again (it was added).
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void load(false), 1000);
    return () => {
      clearInterval(timer);
      // (The settings hold the list of apps: an old copy of it must not be written back.)
      serverSettingsChanged();
      changed.current();
    };
  }, [busy, load]);
  const install = async (a: DriveApp) => {
    setNote("");
    const first = !a.installed;
    if (
      first &&
      !(await askConfirm({
        title: t("apps.drive.confirm", { name: a.name, version: a.version }),
        text: t("apps.drive.confirmText", { drive: a.driveName }),
        ok: t("common:actions.install"),
      }))
    )
      return;
    await post("/api/apps/drive/install", { drive: a.drive, rel: a.rel, sha256: a.sha256 }).then(
      () => load(false),
      (e) => {
        setNote((e as Error).message);
        void load(true);
      },
    );
  };
  const step = (j: AppJob) =>
    j.step === "download"
      ? t("common:appUpdate.download", { percent: j.percent })
      : j.step === "unpack"
        ? t("common:appUpdate.unpack")
        : t("common:appUpdate.start");
  return (
    <div className="box">
      <p className="lead">{t("apps.drive.lead")}</p>
      <div className="rows">
        {found?.apps.map((a) => (
          <div className="src" key={`${a.drive}/${a.rel}/${a.id}`}>
            <b>
              <AppIcon name={a.icon} /> {a.name}
            </b>
            <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
              {a.job && !a.job.done ? (
                <span className="muted">
                  <span className="sx-spin" /> {step(a.job)}
                </span>
              ) : a.newer ? (
                <button className="btn primary small" onClick={() => void install(a)}>
                  <RotateCw /> {t("common:appUpdate.to", { version: a.version })}
                </button>
              ) : a.installed ? (
                <span className="state up">{t("installed")}</span>
              ) : (
                <button className="btn primary small" onClick={() => void install(a)}>
                  <Download /> {t("common:actions.install")}
                </button>
              )}
            </span>
            <small>{a.description}</small>
            <small>
              {[
                a.installed && a.newer ? `${a.installed} → ${a.version}` : a.version,
                fmtSize(a.size),
                a.driveName,
              ].join(" · ")}
            </small>
            {a.job?.done && a.job.error && (
              <span className="warn" style={{ gridColumn: "1 / -1", whiteSpace: "pre-wrap" }}>
                <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {a.job.error}
              </span>
            )}
          </div>
        ))}
      </div>
      {found && !found.apps.length && !looking && <span className="muted small">{t("apps.drive.none")}</span>}
      {(note ? [note] : found?.problems || []).map((p) => (
        <span className="warn small" key={p}>
          {p}
        </span>
      ))}
      <div className="row">
        <button className="btn small" disabled={looking} onClick={() => void load(true)}>
          <RefreshCw className={looking ? "spin" : ""} /> {looking ? t("searching") : t("apps.drive.look")}
        </button>
      </div>
    </div>
  );
}
