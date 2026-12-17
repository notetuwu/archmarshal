// Settings → Usage and limits, the Claude plan's: a bar per limit and when it starts afresh, and extra usage.
import { Trans, useTranslation } from "react-i18next";
import { formatNumber } from "../../../i18n/format";
import { money, tone, until, type Limits } from "./limits";

export function ClaudeLimits({ c }: { c: NonNullable<Limits["claude"]> }) {
  const { t } = useTranslation("settings");
  return (
    <div className="lim">
      <div className="lim-head">
        <b>Claude Code</b>
        {c.usage ? (
          <span className="chip">
            {c.usage.plan
              ? t("limits.plan", { plan: `${c.usage.plan[0].toUpperCase()}${c.usage.plan.slice(1)}` })
              : t("limits.yourPlan")}
          </span>
        ) : (
          <span className="state down">{t("limits.unavailable")}</span>
        )}
      </div>
      {c.usage ? (
        <>
          {c.usage.limits.map((x) => (
            <div className="lim-bar" key={x.name}>
              <span>{x.name[0].toUpperCase() + x.name.slice(1)}</span>
              <i>
                <em
                  className={tone(x.percent, x.near)}
                  style={{ width: `${Math.min(100, Math.max(0, x.percent))}%` }}
                />
              </i>
              <small>
                {[
                  t("limits.used", { pct: formatNumber(Math.round(x.percent) / 100, { style: "percent" }) }),
                  until(x.resetsAt),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
          ))}
          {c.usage.extra && (
            <small className="muted">
              {t(c.usage.extra.reached ? "limits.extraReached" : "limits.extra", {
                used: money(c.usage.extra.used, c.usage.extra.currency),
                cap: money(c.usage.extra.cap, c.usage.extra.currency),
              })}
            </small>
          )}
        </>
      ) : (
        <small className="muted">
          <Trans t={t} i18nKey="limits.noPlan" components={{ code: <code /> }} />
        </small>
      )}
    </div>
  );
}
