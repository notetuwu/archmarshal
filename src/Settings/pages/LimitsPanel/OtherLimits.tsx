// Settings → Usage and limits, the rest: an OpenRouter key's credit, and the services whose limits can't be read.
import { Trans, useTranslation } from "react-i18next";
import { money, tone, type Limits } from "./limits";

export function OpenRouterLimits({ o }: { o: NonNullable<Limits["openrouter"]> }) {
  const { t } = useTranslation("settings");
  return (
    <div className="lim">
      <div className="lim-head">
        <b>OpenRouter</b>
        {"freeTier" in o && o.freeTier && <span className="chip">{t("limits.free")}</span>}
      </div>
      {"note" in o ? (
        <small className="warn">{o.note}</small>
      ) : o.cap ? (
        <div className="lim-bar">
          <span>{t("limits.credit")}</span>
          <i>
            <em
              className={tone((o.used / o.cap) * 100)}
              style={{ width: `${Math.min(100, (o.used / o.cap) * 100)}%` }}
            />
          </i>
          <small>
            {[
              t("limits.creditUsed", { used: money(o.used), cap: money(o.cap) }),
              o.left !== null ? t("limits.creditLeft", { left: money(o.left) }) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
      ) : (
        <small className="muted">{t("limits.noCap", { used: money(o.used) })}</small>
      )}
    </div>
  );
}

/** A key whose limits the service doesn't tell: where to look them up. */
export function UnknownLimits({ id }: { id: "anthropic" | "openai" }) {
  const { t } = useTranslation("settings");
  return (
    <div className="lim">
      <div className="lim-head">
        <b>{id === "anthropic" ? "Anthropic" : "OpenAI"}</b>
      </div>
      <small className="muted">
        <Trans
          t={t}
          i18nKey="limits.unknown"
          components={{
            a: (
              <a
                href={
                  id === "anthropic"
                    ? "https://console.anthropic.com/settings/limits"
                    : "https://platform.openai.com/settings/organization/limits"
                }
                target="_blank"
                rel="noreferrer"
              />
            ),
          }}
        />
      </small>
    </div>
  );
}
