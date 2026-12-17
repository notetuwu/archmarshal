// A download of Strata's under way or paused: how far, how fast, how long still, and its buttons.
import { useTranslation } from "react-i18next";
import { Pause, Play, X } from "lucide-react";
import { downloadLine, share } from "../../../strataWords";
import type { Strata } from "./state";

export function StrataDownload({ s }: { s: Strata }) {
  const { t } = useTranslation("settings");
  const { info, job, paused, dl, run, stop, pause } = s;
  if (!dl) return null;
  return (
    <div className="strata-dl">
      <i className="strata-bar">
        <em className={dl.paused ? "paused" : ""} style={{ width: `${share(dl)}%` }} />
      </i>
      <div className="strata-dl-foot">
        <small className="muted" title={dl.whole ? dl.file : t("strata.dl.file", { nth: dl.nth })}>
          {downloadLine(dl)}
        </small>
        {info.managed && job && (
          <span className="row">
            {paused ? (
              <button className="icon-btn" title={t("strata.resumeTip")} onClick={() => run(job.family, job.model)}>
                <Play />
              </button>
            ) : (
              <button className="icon-btn" title={t("strata.pauseTip")} onClick={pause}>
                <Pause />
              </button>
            )}
            <button className="icon-btn" title={t("strata.cancelTip")} onClick={stop}>
              <X />
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
