// Settings → Apps, how an app is started when it isn't running: its command, its folder, and whether with the portal.
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import type { AppEntry, AppInfo } from "../../../../shared/types";

/** How an app is started when it isn't running: a command and its folder, and whether that happens with the portal.
 *  An app that says how it was started (its manifest) has that filled in, to be saved. */
export function StartFold({
  brand,
  app,
  entry,
  onSave,
}: {
  brand: string;
  app: AppInfo;
  entry: AppEntry;
  onSave: (start: AppEntry["start"]) => void;
}) {
  const { t } = useTranslation("settings");
  const [d, setD] = useState(
    entry.start || { cwd: app.launch?.cwd || "", command: app.launch?.command || "", auto: true },
  );
  const changed = entry.start
    ? d.cwd !== entry.start.cwd || d.command !== entry.start.command || d.auto !== entry.start.auto
    : !!d.command.trim();
  return (
    <>
      {!entry.start && app.launch && (
        <div className="row">
          <button className="btn small" onClick={() => onSave({ ...app.launch!, auto: true })}>
            <Play /> {t("apps.start.auto")}
          </button>
          <span className="muted" style={{ fontSize: ".88em" }}>
            {t("apps.start.autoHint", { app: app.name, brand })}
          </span>
        </div>
      )}
      <details className="fold">
        <summary>
          {entry.start
            ? entry.start.auto
              ? t("apps.start.withBrand", { brand })
              : t("apps.start.withButton")
            : t("apps.start.command")}
        </summary>
        <span className="muted" style={{ fontSize: ".88em" }}>
          <Trans t={t} i18nKey="apps.start.about" values={{ app: app.name }} components={{ code: <code /> }} />
        </span>
        <label className="field">
          {t("apps.start.commandLabel")}
          <input
            value={d.command}
            onChange={(e) => setD({ ...d, command: e.target.value })}
            placeholder="node server.mjs"
            spellCheck={false}
          />
        </label>
        <label className="field">
          {t("apps.start.folder")}
          <input
            value={d.cwd}
            onChange={(e) => setD({ ...d, cwd: e.target.value })}
            placeholder={t("apps.start.folderPlaceholder")}
            spellCheck={false}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={d.auto} onChange={(e) => setD({ ...d, auto: e.target.checked })} />{" "}
          {t("apps.start.withStart", { brand })}
        </label>
        <div className="row">
          <button
            className="btn small"
            disabled={!changed || !d.command.trim()}
            onClick={() => onSave({ cwd: d.cwd.trim(), command: d.command.trim(), auto: d.auto })}
          >
            {t("common:actions.save")}
          </button>
          {entry.start && (
            <button className="link-btn" onClick={() => onSave(undefined)}>
              {t("apps.start.remove")}
            </button>
          )}
        </div>
      </details>
    </>
  );
}
