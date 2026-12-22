// The card at the top of Basalt's page: what it's doing, and Start, Restart and Stop.
import { useTranslation } from "react-i18next";
import { Play, RotateCw, Square } from "lucide-react";
import type { BasaltStatus } from "../../../basalt";
import { formatTime } from "../../../i18n/format";
import { kTokens } from "../StrataPanel";
import type { Act } from "./BasaltPanel";

export function BasaltHero({ s, wanted, act }: { s: BasaltStatus; wanted: number; act: Act }) {
  const { t } = useTranslation("settings");
  const on = s.state === "running" || s.state === "starting";
  const tone = s.state === "running" ? "up" : s.state === "starting" || s.state === "stopping" ? "busy" : "";
  return (
    <div className="box strata-hero">
      <div className="strata-head">
        <span className={`strata-dot ${s.state === "failed" ? "warn" : tone}`} aria-hidden />
        <span className="strata-what">
          <b>
            {t(`local.basalt.state.${s.state}`, { model: s.model })}
            {s.state === "starting" && s.percent != null && ` ${Math.round(s.percent)} %`}
          </b>
          <small>
            Basalt
            {s.stopsAt > 0 && ` · ${t("local.basalt.stopsAt", { time: formatTime(s.stopsAt) })}`}
          </small>
        </span>
        {s.managed && (
          <span className="strata-acts">
            {s.state === "running" && !s.problem && (
              <button
                className="icon-btn"
                title={t("local.basalt.restartTip")}
                onClick={() => act("start", { model: s.model, restart: true })}
              >
                <RotateCw />
              </button>
            )}
            {on && (
              <button className="btn small" onClick={() => act("stop")}>
                <Square /> {t("local.basalt.stop")}
              </button>
            )}
            {(s.state === "off" || s.state === "failed") && !s.problem && (
              <button className="btn primary small" onClick={() => act("start")}>
                <Play /> {t("local.basalt.start")}
              </button>
            )}
          </span>
        )}
      </div>
      {s.problem && <span className="muted small">{t(`local.basalt.problem.${s.problem}`)}</span>}
      {s.error && <span className="warn small">{s.error}</span>}
      {s.state === "running" && !s.problem && s.context > 0 && s.context !== wanted && (
        <div className="strata-note">
          <span className="muted small">{t("local.basalt.runningCtx", { size: kTokens(s.context) })}</span>
          <button className="btn small" onClick={() => act("start", { model: s.model, restart: true })}>
            <RotateCw /> {t("local.basalt.restart")}
          </button>
        </div>
      )}
    </div>
  );
}
