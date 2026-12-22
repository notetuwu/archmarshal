// The apps' island: the newest thing an app that isn't on screen is busy with, at the top of the page (its look:
// ChatIsland/island.css). Under the pointer it opens to the line more and the others; a click opens the app.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Activity } from "../shared/activity";
import type { AppInfo } from "../shared/types";
import { ActivityRing, key } from "./Activity";
import { AppIcon } from "./icons";

interface Props {
  list: Activity[];
  apps: AppInfo[];
  hiddenApp: string;
  onOpen: (app: string) => void;
}

export function ActivityIsland({ list, apps, hiddenApp, onOpen }: Props) {
  const { t } = useTranslation("common");
  const shown = list.filter((a) => a.app !== hiddenApp);
  const [wide, setWide] = useState(false);
  if (!shown.length) return null;
  const app = (id: string) => apps.find((x) => x.id === id);
  const far = (a: Activity) =>
    a.state === "done"
      ? t("activity.done")
      : a.state === "error"
        ? t("activity.failed")
        : a.progress != null
          ? `${Math.round(a.progress * 100)}%`
          : "";
  return (
    <div
      className={`island${wide ? " wide" : ""}`}
      onMouseEnter={() => setWide(true)}
      onMouseLeave={() => setWide(false)}
    >
      {(wide ? shown : shown.slice(0, 1)).map((a) => (
        <button type="button" key={key(a)} className="island-row" onClick={() => onOpen(a.app)}>
          {/* (Its icon in the ring while it runs; then the tick or the warning alone.) */}
          <span className={`island-icon${a.state === "running" ? " ringed" : ""}`}>
            {a.state === "running" && <AppIcon name={app(a.app)?.icon} />}
            <ActivityRing a={a} size={24} />
          </span>
          <span className="island-text">
            <b>{a.label}</b>
            {wide && a.detail && <small>{a.detail}</small>}
          </span>
          {far(a) && <span className="island-pct">{far(a)}</span>}
          {!wide && shown.length > 1 && <span className="island-more">+{shown.length - 1}</span>}
        </button>
      ))}
    </div>
  );
}
