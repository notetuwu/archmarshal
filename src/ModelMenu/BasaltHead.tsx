// Under Basalt's heading in the model menu: what it's doing, the buttons that start, restart and stop it, and the
// question before a model that's answering is cut off.
import { Play, RotateCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { BasaltMenu } from "./useBasaltMenu";

export function BasaltHead({ b }: { b: BasaltMenu }) {
  const { t } = useTranslation("chat");
  const s = b.status;
  if (!s?.managed) return null;
  const tone = s.state === "running" ? "up" : s.state === "starting" || s.state === "stopping" ? "busy" : "";
  return (
    <>
      <div className="menu-strata">
        <span className={`state ${tone}`} title={s.error || undefined}>
          {t(`models.basaltState.${s.state}`, { model: s.model })}
          {s.state === "starting" && s.percent != null && ` ${Math.round(s.percent)} %`}
        </span>
        <span className="menu-strata-acts">
          {(s.state === "off" || s.state === "failed") && !s.problem && (
            <button
              type="button"
              className="icon-btn"
              title={t("models.basaltStart")}
              onClick={() => b.run({ path: "start", body: {} })}
            >
              <Play />
            </button>
          )}
          {s.state === "running" && !s.problem && (
            <button
              type="button"
              className="icon-btn"
              title={t("models.strataRestart", { model: s.model })}
              onClick={() => b.run({ path: "start", body: { model: s.model, restart: true } })}
            >
              <RotateCw />
            </button>
          )}
          {(s.state === "running" || s.state === "starting") && (
            <button
              type="button"
              className="icon-btn"
              title={t("models.strataStop", { model: s.model })}
              onClick={() => b.run({ path: "stop", body: {} })}
            >
              <Square />
            </button>
          )}
        </span>
      </div>
      {b.ask && (
        <div className="menu-ask" role="alertdialog">
          <span>{t("models.basaltBusy")}</span>
          <span className="row">
            <button type="button" className="btn small" onClick={b.cancel}>
              {t("common:actions.cancel")}
            </button>
            <button type="button" className="btn small primary" onClick={() => b.run(b.ask!, true)}>
              {b.ask.path === "stop" ? t("models.stop") : t("models.switch")}
            </button>
          </span>
        </div>
      )}
      {b.note && <div className="menu-ask warn">{b.note}</div>}
    </>
  );
}
