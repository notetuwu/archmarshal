// Settings → Start page: what shows when Archmarshal is opened in a new tab or window (src/start.ts decides, an
// address that names a place and a reload coming first). Kept with the server's settings, so it follows the person
// to another browser and to the desktop window; "where I left off" is each browser's own.
import { useContext, useState } from "react";
import type { AppInfo, SettingsView, StartSettings } from "../../../shared/types";
import { useTranslation } from "react-i18next";
import { put } from "../../api";
import { aiOn } from "../../side";
import { Projects } from "../../projects/runs";
import "../../code/css/inlineai.css";
import { StartPick as Pick } from "./StartPick";

/** Each choice: its label, and the helper line under it ("": none). */
const SHOW: [StartSettings["show"], string, string][] = [
  ["new", "start.show.new", ""],
  ["last", "start.show.last", "start.show.lastHint"],
  ["project", "start.show.project", "start.show.projectHint"],
  ["app", "start.show.app", ""],
];

/** The apps that have a page to open with (Mail among them). */
export const openableApps = (apps: AppInfo[]) =>
  apps.filter((a) => a.enabled && a.id !== "skills" && (a.id === "mail" || !!a.frameUrl || !a.running));

export function StartSetting({
  brand,
  start,
  apps,
  onSaved,
  onNote,
}: {
  brand: string;
  start: StartSettings;
  apps: AppInfo[];
  onSaved: (s: SettingsView) => void;
  onNote: (note: string) => void;
}) {
  const { t } = useTranslation("settings");
  const [now, setNow] = useState(start);
  const { projects } = useContext(Projects);
  const choices = openableApps(apps);
  const save = async (patch: Partial<StartSettings>) => {
    setNow((s) => ({ ...s, ...patch }));
    onNote(t("head.saving"));
    try {
      onSaved(await put<SettingsView>("/api/settings", { start: patch }));
      onNote(t("common:actions.saved"));
    } catch (e) {
      onNote((e as Error).message);
    }
  };
  // (Picking "A project" or "An app" with none chosen yet takes the one used last, so it's never left at nothing.)
  const show = (v: StartSettings["show"]) => {
    const recent = [...projects].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    save({
      show: v,
      ...(v === "project" && !projects.some((p) => p.id === now.project) && recent ? { project: recent.id } : {}),
      ...(v === "app" && !choices.some((a) => a.id === now.app) && choices[0] ? { app: choices[0].id } : {}),
    });
  };
  const about = SHOW.find(([v]) => v === now.show)![2];
  const goneProject =
    now.show === "project" && now.project && projects.length > 0 && !projects.some((p) => p.id === now.project);
  const goneApp = now.show === "app" && now.app && apps.length > 0 && !choices.some((a) => a.id === now.app);
  return (
    <div className="box ai-set">
      <div className="row">
        <span>{t("start.label", { brand })}</span>
        <div className="seg">
          {SHOW.filter(([v]) => aiOn() || v === "last" || v === "app").map(([v, label]) => (
            <button key={v} type="button" className={now.show === v ? "on" : ""} onClick={() => show(v)}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {(now.show === "project" || now.show === "app") && (
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{now.show === "project" ? t("start.project") : t("start.app")}</span>
            {now.show === "project" ? (
              <Pick
                words={{ pick: t("start.pickProject"), find: t("start.findProject"), none: t("start.noMatchProject") }}
                value={now.project}
                items={[...projects]
                  .sort((a, b) => b.updatedAt - a.updatedAt)
                  .map((p) => ({ id: p.id, name: p.name, note: p.folder }))}
                onChange={(project) => save({ project })}
                empty={t("start.noProjects")}
              />
            ) : (
              <Pick
                words={{ pick: t("start.pickApp"), find: t("start.findApp"), none: t("start.noMatchApp") }}
                value={now.app}
                items={choices.map((a) => ({ id: a.id, name: a.name, note: a.running ? "" : t("status.notRunning") }))}
                onChange={(app) => save({ app })}
                empty={t("start.noApps")}
              />
            )}
          </div>
        </div>
      )}
      {about && <span className="muted small">{t(about)}</span>}
      {(goneProject || goneApp) && (
        <span className="muted small">{goneProject ? t("start.goneProject") : t("start.goneApp")}</span>
      )}
      {now.show === "project" && !projects.length && <span className="muted small">{t("start.noProjectsYet")}</span>}
    </div>
  );
}
