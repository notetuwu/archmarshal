// The bar above an app's page: its name, whether it runs (and on which version), Start, Restart, Reload and
// "open on its own"; and what shows while an app that isn't running has no page yet.
import { useTranslation } from "react-i18next";
import { ExternalLink, LoaderCircle, Play, RefreshCw, RotateCw, TriangleAlert } from "lucide-react";
import type { AppInfo, SettingsView } from "../../shared/types";
import { AppUpdate } from "../AppUpdate";
import type { Frame } from "./useFrame";

export function AppFrameBar({ f, settings, shownApp }: { f: Frame; settings: SettingsView; shownApp: AppInfo }) {
  const { t } = useTranslation("common");
  const { frames, ready, silent, restarting, restartNote, startShown, restartApp, reload } = f.frames;
  const old = !!(
    shownApp.running &&
    frames[shownApp.id] &&
    silent[shownApp.id] === frames[shownApp.id].key &&
    ready[shownApp.id] !== frames[shownApp.id].key
  );
  return (
    <>
      <div className="frame-bar">
        <b>{shownApp.name}</b>
        <span className={`state ${shownApp.running ? "up" : "down"}`}>
          {shownApp.running
            ? shownApp.version
              ? t("app.runningVersion", { version: shownApp.version })
              : t("app.running")
            : t("app.notRunning")}
        </span>
        {old && (
          <span className="frame-warn">
            <TriangleAlert /> {t("app.oldPage", { brand: settings.theme.brand })}
          </span>
        )}
        <span className="fill" />
        {restartNote && <span className="muted">{restartNote}</span>}
        <AppUpdate a={shownApp} onUpdate={f.updateApp} words />
        {!shownApp.running && settings.apps.some((e) => e.url === shownApp.url && e.start) && (
          <button
            className="link-btn"
            disabled={!!restarting}
            title={t("app.startTip")}
            onClick={() => startShown(shownApp)}
          >
            <Play /> {restarting ? t("app.starting") : t("app.start")}
          </button>
        )}
        {shownApp.restart && shownApp.running && (
          <button
            className="link-btn"
            disabled={!!restarting}
            title={t("app.restartTip")}
            onClick={() => restartApp(shownApp)}
          >
            <RotateCw className={restarting ? "spin" : ""} /> {restarting ? t("app.restarting") : t("app.restart")}
          </button>
        )}
        <button className="link-btn" onClick={() => reload(shownApp.id)}>
          <RefreshCw /> {t("app.reload")}
        </button>
        <a className="link-btn" href={shownApp.url} target="_blank" rel="noreferrer">
          <ExternalLink /> {t("app.openOwn")}
        </a>
      </div>
      {!frames[shownApp.id] && (
        <div className="empty frame-wait">
          {restarting === shownApp.id ? (
            <>
              <LoaderCircle className="spin" /> {t("app.startingApp", { name: shownApp.name })}
            </>
          ) : (
            restartNote || t("app.appNotRunning", { name: shownApp.name })
          )}
        </div>
      )}
    </>
  );
}
