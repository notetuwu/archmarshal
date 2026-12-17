// The card at the top of Strata's page: what Strata is doing, said once, with what can be done about it right there.
import { useTranslation } from "react-i18next";
import { Play, RotateCw, Square } from "lucide-react";
import { formatTime } from "../../../i18n/format";
import { ProgramUpdate } from "../../../ProgramUpdate";
import { stateWords } from "../../../strataWords";
import type { Strata } from "./state";
import { StrataDownload } from "./StrataDownload";
import { StrataInstall } from "./StrataInstall";
import { kTokens } from "./words";

interface Props {
  s: Strata;
  /** The setting "keep the model loaded", in minutes (0: always). */
  idle?: number;
  /** Strata was updated: the page and the lists are read again. */
  updated: () => void;
}

export function StrataHero({ s, idle, updated }: Props) {
  const { t } = useTranslation("settings");
  const { info, status, st, working, dl, isOn, run, startLast, stop, restart } = s;
  const stopsAt = st === "running" && idle ? status.stopsAt : 0;
  const words = stateWords(status),
    on = info.models.find(isOn);
  const canStart = (st === "off" || st === "failed") && info.managed && info.models.some((m) => !m.problem);
  const where = info.installed
    ? [info.version ? `Strata ${info.version}` : "Strata", info.url.replace(/^https?:\/\//, "")].join(" · ")
    : t("strata.about");
  return (
    <div className="box strata-hero">
      <div className="strata-head">
        <span className={`strata-dot ${words.tone}`} aria-hidden />
        <span className="strata-what">
          <b title={status.error || undefined}>{info.installed ? words.text : t("strata.install.title")}</b>
          <small>
            {where}
            {stopsAt > 0 && info.managed && (
              <>
                {" "}
                ·{" "}
                <span title={t("strata.stopsTip")}>
                  {stopsAt > Date.now() + 20_000
                    ? t("strata.stopsAt", { time: formatTime(stopsAt) })
                    : t("strata.stopsSoon")}
                </span>
              </>
            )}
          </small>
        </span>
        {info.installed && info.managed && (
          <span className="strata-acts">
            {st === "running" && (
              <>
                <button className="icon-btn" title={t("strata.restartTip")} disabled={working} onClick={restart}>
                  <RotateCw />
                </button>
                <button className="btn small" disabled={st !== "running"} onClick={stop}>
                  <Square /> {t("strata.stop")}
                </button>
              </>
            )}
            {canStart && (
              <button
                className="btn primary small"
                onClick={startLast}
                title={status.last ? t("strata.startTip", { model: status.last }) : undefined}
              >
                <Play /> {t("strata.start")}
              </button>
            )}
          </span>
        )}
      </div>
      {!info.installed && <StrataInstall s={s} />}
      {info.installed && !info.managed && <span className="muted small">{t("strata.remote")}</span>}
      {info.installed && info.managed && <ProgramUpdate api="/api/strata" name="Strata" onDone={updated} />}
      {/* A download under way or paused: how far, how fast, how long still, and its buttons. */}
      {info.installed && dl && <StrataDownload s={s} />}
      {st === "starting" && (
        <small className="muted strata-line">
          {status.line && status.line !== "Starting…" ? status.line : t("starting")}
        </small>
      )}
      {st === "failed" && (
        <span className="warn small">{t("strata.failed", { model: status.model, error: status.error })}</span>
      )}
      {/* The setting was changed while a model runs: it still has the context it was started with. */}
      {st === "running" && info.managed && info.context > 0 && info.context !== info.wanted && on && (
        <div className="strata-note">
          <span className="muted small">{t("strata.ctxRunning", { size: kTokens(info.context) })}</span>
          <button className="btn small" title={t("strata.ctxRestartTip")} onClick={() => run(on.family, on.model)}>
            <RotateCw /> {t("strata.ctxRestart", { size: kTokens(info.wanted) })}
          </button>
        </div>
      )}
    </div>
  );
}
