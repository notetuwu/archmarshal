// How Basalt's model is run: its context, whether it reads pictures, and how long it thinks.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CTX_SIZES, type AiDraft, type Change } from "../../useAiSaving";
import { kTokens } from "../StrataPanel";

/** The most Basalt can be given, in thousands of tokens. */
const MOST_K = 1024;
const LIMITS = [0, 2048, 8192, 16384];
const LEVELS = [
  ["low", "local.strata.thinkingOptions.low"],
  ["high", "local.strata.thinkingOptions.high"],
  ["xhigh", "local.strata.thinkingOptions.xhigh"],
] as const;

export function BasaltModelOptions({ ai, change }: { ai: AiDraft; change: Change }) {
  const { t } = useTranslation("settings");
  // (A context that isn't one of the buttons was typed: it shows in the field.)
  const [own, setOwn] = useState(() =>
    CTX_SIZES.includes(ai.basaltCtx) ? "" : String(Math.round(ai.basaltCtx / 1024)),
  );
  const levels = (key: "basaltEffort" | "basaltCodeEffort") => (
    <div className="seg">
      {LEVELS.map(([v, label]) => (
        <button key={v} className={ai[key] === v ? "on" : ""} onClick={() => change({ [key]: v })}>
          {t(label)}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <div className="set-row">
        <span title={t("local.basalt.contextTip")}>{t("local.basalt.context")}</span>
        <span className="set-pick">
          <div className="seg">
            {CTX_SIZES.map((n) => (
              <button
                key={n}
                className={ai.basaltCtx === n && !own ? "on" : ""}
                onClick={() => {
                  setOwn("");
                  change({ basaltCtx: n });
                }}
              >
                {kTokens(n)}
              </button>
            ))}
          </div>
          <label className={`set-own${own ? " on" : ""}`} title={t("local.strata.ownContextTip")}>
            <input
              value={own}
              inputMode="numeric"
              placeholder={t("local.strata.ownContextPlaceholder")}
              aria-label={t("local.strata.ownContextAria")}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d]/g, "").slice(0, 4);
                setOwn(v);
                const k = Number(v);
                if (k >= 4 && k <= MOST_K) change({ basaltCtx: k * 1024 }, true);
              }}
            />
            k
          </label>
        </span>
      </div>
      <div className="set-row" title={t("local.basalt.imagesTip")}>
        <span>{t("local.basalt.images")}</span>
        <input
          type="checkbox"
          aria-label={t("local.basalt.images")}
          checked={ai.basaltVision}
          onChange={(e) => change({ basaltVision: e.target.checked })}
        />
      </div>
      <div className="set-row">
        <span title={`${t("local.basalt.thinkingTip")} ${t("local.strata.thinkingNow")}`}>
          {t("local.strata.thinking")}
        </span>
        {levels("basaltEffort")}
      </div>
      <div className="set-row">
        <span title={t("local.strata.thinkingNow")}>{t("local.strata.thinkingCode")}</span>
        {levels("basaltCodeEffort")}
      </div>
      <div className="set-row">
        <span title={t("local.basalt.limitTip")}>{t("local.basalt.limit")}</span>
        <div className="seg">
          {LIMITS.map((n) => (
            <button
              key={n}
              className={ai.basaltThinkLimit === n ? "on" : ""}
              onClick={() => change({ basaltThinkLimit: n })}
            >
              {n ? kTokens(n) : t("local.basalt.noLimit")}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
