// The apps in the left bar: each one with a page, with what it's busy with, its unread count, or whether it runs.
import { useTranslation } from "react-i18next";
import { AppWindow, Settings, Shapes } from "lucide-react";
import type { Activity } from "../../shared/activity";
import type { AppInfo } from "../../shared/types";
import { ActivityRing } from "../Activity";
import type { View } from "../App";
import { openMenu } from "../ContextMenu";
import { AppUpdate } from "../AppUpdate";
import { pickIcon } from "../IconPick";
import { AppIcon } from "../icons";
import { hasPage } from "./parts";

interface Props {
  apps: AppInfo[];
  view: View;
  onOpenApp: (id: string) => void;
  onAppSettings: () => void;
  onUpdate: (a: AppInfo) => void;
  /** The apps are all the bar has: full rows, not a list under a heading. */
  flat?: boolean;
  badges?: Record<string, number>;
  activity?: Record<string, Activity>;
}

export function AppsList({ apps, view, onOpenApp, onAppSettings, onUpdate, flat, badges, activity }: Props) {
  const { t } = useTranslation("common");
  return (
    <div className={flat ? "side-apps" : "side-list apps"}>
      {apps.filter(hasPage).map((a) => {
        return (
          <button
            key={a.id}
            className={`nav${(view.kind === "app" && view.id === a.id) || (view.kind === "mail" && a.id === "mail") || (view.kind === "drive" && a.id === "drive") ? " on" : ""}`}
            onClick={() => onOpenApp(a.id)}
            onContextMenu={(e) =>
              openMenu(e, [
                { icon: AppWindow, label: t("contextMenu.open"), run: () => onOpenApp(a.id) },
                { icon: Shapes, label: t("contextMenu.appIcon"), run: () => pickIcon(a) },
                { icon: Settings, label: t("contextMenu.appSettings"), run: onAppSettings },
              ])
            }
            title={t(a.running ? "sidebar.appRunning" : "sidebar.appNotRunning", { name: a.name })}
          >
            <AppIcon name={a.icon} />
            <span className="grow">{a.name}</span>
            <AppUpdate a={a} onUpdate={onUpdate} />
            {activity?.[a.id] ? (
              <ActivityRing a={activity[a.id]} />
            ) : (badges?.[a.id] || 0) > 0 ? (
              <b className="count" title={t("sidebar.unread", { count: badges![a.id] })}>
                {badges![a.id]}
              </b>
            ) : (
              a.running && !a.builtIn && <span className="dot up" />
            )}
          </button>
        );
      })}
      {!apps.some(hasPage) && (
        <span className="nav">
          <span className="grow">{t("sidebar.noApps")}</span>
        </span>
      )}
    </div>
  );
}
