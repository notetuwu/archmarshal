// Strata's settings on its page, second part: how long a model stays loaded, the download speed limit, its address.
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/format";
import { RATES, type AiDraft, type Change } from "./useAiSaving";

interface Props {
  ai: AiDraft;
  change: Change;
  ownRate: string;
  setOwnRate: (s: string) => void;
}

export function StrataKeepOptions({ ai, change, ownRate, setOwnRate }: Props) {
  const { t } = useTranslation("settings");
  return (
    <>
      <div className="set-row">
        <span
          title={`${t("local.strata.keepTip")} ${ai.strataIdle ? t("local.strata.keepIdle") : t("local.strata.keepAlways")}`}
        >
          {t("local.strata.keep")}
        </span>
        <div className="seg">
          {(
            [
              [15, "local.strata.keepOptions.min15"],
              [60, "local.strata.keepOptions.h1"],
              [240, "local.strata.keepOptions.h4"],
              [0, "local.strata.keepOptions.always"],
            ] as const
          ).map(([n, label]) => (
            <button key={n} className={ai.strataIdle === n ? "on" : ""} onClick={() => change({ strataIdle: n })}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      <div className="set-row">
        <span title={`${t("local.strata.speedTip")} ${t("local.strata.speedNow")}`}>{t("local.strata.speed")}</span>
        <span className="set-pick">
          <div className="seg">
            {RATES.map((n) => (
              <button
                key={n}
                className={ai.strataRate === n && !ownRate ? "on" : ""}
                onClick={() => {
                  setOwnRate("");
                  change({ strataRate: n });
                }}
              >
                {n ? `${formatNumber(n)} MB/s` : t("local.strata.speedOptions.none")}
              </button>
            ))}
          </div>
          <label className={`set-own${ownRate ? " on" : ""}`} title={t("local.strata.speedOwnTip")}>
            <input
              value={ownRate}
              inputMode="decimal"
              placeholder={t("local.strata.ownContextPlaceholder")}
              aria-label={t("local.strata.speedOwnAria")}
              onChange={(e) => {
                const v = e.target.value
                  .replace(/[^\d.,]/g, "")
                  .replace(",", ".")
                  .slice(0, 6);
                setOwnRate(v);
                const n = Number(v);
                if (n >= 0.1 && n <= 10000) change({ strataRate: n }, true);
              }}
            />
            MB/s
          </label>
        </span>
      </div>
      <details className="fold set-more">
        <summary>{t("local.strata.advanced")}</summary>
        <label className="field">
          {t("local.strata.address")}
          <input
            value={ai.strataUrl}
            onChange={(e) => change({ strataUrl: e.target.value }, true)}
            placeholder="http://127.0.0.1:8080"
            spellCheck={false}
          />
        </label>
      </details>
    </>
  );
}
