// Strata's settings on its page, first part: whether it starts with Archmarshal, its context and how long it thinks.
import { useTranslation } from "react-i18next";
import { ContextPlan, kTokens } from "./pages/StrataPanel";
import { CTX_SIZES, type AiDraft, type Change } from "./useAiSaving";

interface Props {
  ai: AiDraft;
  change: Change;
  ownCtx: string;
  setOwnCtx: (s: string) => void;
  /** The model Strata starts with, by its name ("" when none is set). */
  strataModel: string;
}

export function StrataStartOptions({ ai, change, ownCtx, setOwnCtx, strataModel }: Props) {
  const { t } = useTranslation("settings");
  return (
    <>
      {/* Each row: what it is (its explanation in the tooltip) and the choice. */}
      <div
        className="set-row"
        title={
          strataModel ? t("local.strata.autoStartModelHint", { model: strataModel }) : t("local.strata.autoStartHint")
        }
      >
        <span>{t("local.strata.autoStart")}</span>
        <input
          type="checkbox"
          aria-label={t("local.strata.autoStart")}
          checked={ai.autoStart.strata}
          onChange={(e) => change({ autoStart: { ...ai.autoStart, strata: e.target.checked } })}
        />
      </div>
      <div className="set-row">
        <span title={`${t("local.strata.contextTip")} ${t("local.strata.nextStart")}`}>
          {t("local.strata.context")}
        </span>
        <span className="set-pick">
          <div className="seg">
            {CTX_SIZES.map((n) => (
              <button
                key={n}
                className={ai.strataCtx === n && !ownCtx ? "on" : ""}
                onClick={() => {
                  setOwnCtx("");
                  change({ strataCtx: n });
                }}
              >
                {kTokens(n)}
              </button>
            ))}
          </div>
          <label className={`set-own${ownCtx ? " on" : ""}`} title={t("local.strata.ownContextTip")}>
            <input
              value={ownCtx}
              inputMode="numeric"
              placeholder={t("local.strata.ownContextPlaceholder")}
              aria-label={t("local.strata.ownContextAria")}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d]/g, "").slice(0, 4);
                setOwnCtx(v);
                const k = Number(v);
                if (k >= 4 && k <= 8192) change({ strataCtx: k * 1024 }, true);
              }}
            />
            k
          </label>
        </span>
      </div>
      <ContextPlan context={ai.strataCtx} />
      <div className="set-row">
        <span title={`${t("local.strata.thinkingTip")} ${t("local.strata.thinkingNow")}`}>
          {t("local.strata.thinking")}
        </span>
        <div className="seg">
          {(
            [
              ["off", "local.strata.thinkingOptions.off"],
              ["low", "local.strata.thinkingOptions.low"],
              ["high", "local.strata.thinkingOptions.high"],
              ["xhigh", "local.strata.thinkingOptions.xhigh"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} className={ai.strataEffort === v ? "on" : ""} onClick={() => change({ strataEffort: v })}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span title={t("local.strata.thinkingNow")}>{t("local.strata.thinkingCode")}</span>
        <div className="seg">
          {(
            [
              ["low", "local.strata.thinkingOptions.low"],
              ["high", "local.strata.thinkingOptions.high"],
              ["xhigh", "local.strata.thinkingOptions.xhigh"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} className={ai.codeEffort === v ? "on" : ""} onClick={() => change({ codeEffort: v })}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
