// The sidebar's Activity tab (Details.tsx): what happened to the thing, by day — who uploaded, deleted, renamed,
// moved, shared, opened. A folder's covers everything under it, or (the .seg) the folder alone.
import { UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DriveActivityEvent } from "../../../shared/drive";
import { Avatar } from "../../Avatar";
import { formatDateTime, formatTime } from "../../i18n/format";
import { FileGlyph } from "../FileGlyph";
import { dayOf, guestOf, iconOf, whatOf } from "./activity";

export function ActivityTab({
  rel,
  isDir,
  acts,
  below,
  setBelow,
}: {
  rel: string;
  isDir: boolean;
  acts: DriveActivityEvent[] | null;
  below: boolean;
  setBelow: (v: boolean) => void;
}) {
  const { t } = useTranslation("drive");
  let lastDay = "";
  return (
    <div className="dv-info-body">
      {isDir && (
        <div className="seg dv-act-scope" role="group" aria-label={t("info.scopeTip")}>
          <button type="button" className={below ? "" : "on"} onClick={() => setBelow(false)}>
            {t("info.scopeHere")}
          </button>
          <button type="button" className={below ? "on" : ""} onClick={() => setBelow(true)}>
            {t("info.scopeBelow")}
          </button>
        </div>
      )}
      {acts === null ? (
        <p className="muted small">{t("loading")}</p>
      ) : !acts.length ? (
        <p className="dv-act-empty">{t("info.activityEmpty")}</p>
      ) : (
        <div className="dv-acts">
          {acts.map((a, i) => {
            const I = iconOf(a.what);
            const day = dayOf(t, a.at),
              head = day !== lastDay;
            lastDay = day;
            const guest = guestOf(a);
            return (
              <div key={`${a.at}-${i}`}>
                {head && <h5 className="dv-act-day">{day}</h5>}
                <div className="dv-act">
                  {guest ? (
                    <Avatar name={guest} />
                  ) : (
                    <span className="avatar dv-me">
                      <UserRound />
                    </span>
                  )}
                  <span className="dv-act-body">
                    <span>
                      <b>{guest || t("activity.you")}</b> <I className="dv-act-ic" /> {whatOf(t, a)}
                    </span>
                    {a.rel !== rel && (
                      <span className="dv-act-item">
                        <FileGlyph
                          name={a.rel.split("/").pop() || ""}
                          kind=""
                          dir={!/\.[^/]+$/.test(a.rel)}
                          size={14}
                        />
                        {a.rel.slice(rel ? rel.length + 1 : 0)}
                      </span>
                    )}
                    {a.what === "override" && a.detail && <small>{a.detail}</small>}
                    <small title={formatDateTime(a.at)}>{formatTime(a.at)}</small>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
