// Strata's page, the Installed tab: the models Strata has, which one runs, and the one being got.
import { useTranslation } from "react-i18next";
import { Square } from "lucide-react";
import { GetButton } from "./GetButton";
import { RemoveModel } from "./RemoveModel";
import type { Strata } from "./state";
import { same } from "./words";

export function HaveTab({ s, onFind }: { s: Strata; onFind: () => void }) {
  const { t } = useTranslation("settings");
  const { info, status, st, job, working, paused, isJob, isOn, stop } = s;
  return (
    <div className="box">
      <div className="rows">
        {info.models.map((m) => {
          const on = isOn(m),
            again = working && (isJob(m.family, m.model) || same(status.model, m.id));
          return (
            <div className="src" key={m.id}>
              <b>{m.id}</b>
              {on && !again ? (
                <span className="row" style={{ flexWrap: "nowrap" }}>
                  <span className="state up">{t("strata.state.running")}</span>
                  <RemoveModel s={s} m={m} />
                </span>
              ) : (
                <GetButton s={s} family={m.family} model={m.model} have extra={<RemoveModel s={s} m={m} />} />
              )}
              <small className={m.problem ? "warn" : ""}>
                {m.problem ||
                  (again
                    ? st === "downloading"
                      ? t("strata.now.downloading", { model: "" }).trim()
                      : t("starting")
                    : on
                      ? t("strata.inMenu")
                      : st === "stopping" && same(status.model, m.id)
                        ? t("strata.now.stopping")
                        : t("status.notRunning"))}
              </small>
            </div>
          );
        })}
        {/* A model being got that isn't installed yet: listed here too, with how far it is. */}
        {(working || paused) &&
          job &&
          !info.models.some((m) => isJob(m.family, m.model) || same(status.model, m.id)) && (
            <div className="src">
              <b>{status.model || job.model}</b>
              <GetButton s={s} family={job.family} model={job.model} have={false} />
              <small>
                {st === "downloading" || paused ? t("strata.now.downloading", { model: "" }).trim() : t("starting")}
              </small>
            </div>
          )}
        {!info.models.length && !(working || paused) && (
          <div className="src">
            <span className="muted">{t("noneYet")}</span>
            <button className="btn small" onClick={onFind}>
              {t("strata.findTab")}
            </button>
          </div>
        )}
        {st === "running" && !info.models.some(isOn) && (
          <div className="src">
            <b>{status.model || t("strata.unnamed")}</b>
            <span className="row" style={{ flexWrap: "nowrap" }}>
              <span className="state up">{t("strata.state.running")}</span>
              <button className="icon-btn" title={t("strata.stopTip")} disabled={!info.managed} onClick={stop}>
                <Square />
              </button>
            </span>
            <small>{t("strata.startedElsewhere")}</small>
          </div>
        )}
      </div>
    </div>
  );
}
