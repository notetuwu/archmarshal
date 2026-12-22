// Which local model is loaded when Archmarshal starts: one choice for Strata and Basalt, since the graphics card holds
// one model at a time.
import { useTranslation } from "react-i18next";
import type { AiDraft, Change } from "./useAiSaving";

export function StartupLoad({
  ai,
  change,
  strata,
  basalt,
}: {
  ai: AiDraft;
  change: Change;
  strata: string;
  basalt: string;
}) {
  const { t } = useTranslation("settings");
  const { autoStart } = ai,
    now = autoStart.strata ? "strata" : autoStart.basalt ? "basalt" : "none",
    model = now === "strata" ? strata : now === "basalt" ? basalt : "";
  const options = [
    ["none", t("local.startup.none")],
    ["strata", "Strata"],
    ["basalt", "Basalt"],
  ] as const;
  return (
    <div className="box">
      <div className="set-row">
        <span>{t("local.startup.name")}</span>
        <div className="seg">
          {options.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={now === id ? "on" : ""}
              aria-pressed={now === id}
              onClick={() => change({ autoStart: { ...autoStart, strata: id === "strata", basalt: id === "basalt" } })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <span className="muted">
        {now === "none"
          ? t("local.startup.noneHint")
          : model
            ? t("local.startup.modelHint", { model })
            : t("local.startup.lastHint")}
      </span>
    </div>
  );
}
