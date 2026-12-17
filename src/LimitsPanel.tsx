// Settings → Usage and limits: how much of each connected AI is left. The Claude plan's limits as Claude
// Code reports them (bars, and when each starts afresh), a Gemini key's exact limits per model, an OpenRouter key's
// credit. Models on this computer have none.
import { Fragment, useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { api, put } from "./api";
import { formatNumber, formatRelative } from "./i18n/format";

interface UsageLimit {
  name: string;
  percent: number;
  resetsAt?: number;
  near?: boolean;
}
type Limit = number | null;
interface Limits {
  claude: {
    usage: {
      plan: string;
      limits: UsageLimit[];
      extra?: { used: number; cap: number; currency: string; reached: boolean };
    } | null;
  } | null;
  gemini: {
    limits: {
      project: string;
      billing: boolean | null;
      models: { model: string; perDay?: Limit; perMinute?: Limit; used: number }[];
      resetsAt: number;
    } | null;
    note: string;
    project: string;
  } | null;
  openrouter: { used: number; cap: number | null; left: number | null; freeTier: boolean } | { note: string } | null;
  unknown: ("anthropic" | "openai")[];
}

/** "Resets in 3 hours": when a limit starts afresh. */
function until(at?: number) {
  if (!at) return "";
  return i18n.t("settings:limits.resets", { when: formatRelative(Math.max(at, Date.now())) });
}
/** A bar's colour: calm until it matters (from 80% used, or when the service calls it close), red only when it's used up. */
const tone = (percent: number, near = false) => (percent >= 100 ? "out" : percent >= 80 || near ? "near" : "");
const money = (n: number, currency = "USD") =>
  formatNumber(n, { style: "currency", currency, maximumFractionDigits: 2 });

export function LimitsPanel({ brand }: { brand: string }) {
  const { t } = useTranslation("settings");
  const [l, setL] = useState<Limits | null>(null);
  const [loading, setLoading] = useState(false);
  const [project, setProject] = useState<string | null>(null);
  const load = useCallback((fresh = false) => {
    setLoading(true);
    return api<Limits>(`/api/limits${fresh ? "?fresh=1" : ""}`)
      .then(setL)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (!l) return <p className="muted">{loading ? t("limits.loading") : t("limits.failed")}</p>;
  const c = l.claude,
    g = l.gemini,
    o = l.openrouter;
  const nothing = !c && !g && !o && !l.unknown.length;

  return (
    <>
      <div className="rows">
        {c && (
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
        )}
        {g && (
          <div className="lim">
            <div className="lim-head">
              <b>Google Gemini</b>
              {g.limits && (
                <span className="chip">
                  {g.limits.billing === true
                    ? t("limits.paid")
                    : g.limits.billing === false
                      ? t("limits.free")
                      : t("limits.tierUnknown")}
                </span>
              )}
              <span className="fill" />
              <span className="muted" style={{ fontSize: ".86em" }}>
                {t("limits.project")}
              </span>
              <input
                className="lim-project"
                value={project ?? g.project}
                onChange={(e) => setProject(e.target.value)}
                placeholder={t("limits.projectPlaceholder")}
                spellCheck={false}
                onBlur={async () => {
                  if (project !== null && project.trim() !== g.project) {
                    await put("/api/settings", { ai: { geminiProject: project.trim() } }).catch(() => {});
                    setProject(null);
                    load(true);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                title={t("limits.projectTip")}
              />
            </div>
            {g.note && <small className={g.limits ? "muted" : "warn"}>{g.note}</small>}
            {g.limits &&
              (g.limits.models.length ? (
                <>
                  {g.limits.models.map((m) => {
                    const day = typeof m.perDay === "number" && m.perDay > 0 ? m.perDay : 0,
                      percent = day ? (m.used / day) * 100 : 0;
                    return (
                      <div className="lim-bar" key={m.model}>
                        <span title={m.model}>{m.model}</span>
                        <i>
                          {day > 0 && <em className={tone(percent)} style={{ width: `${Math.min(100, percent)}%` }} />}
                        </i>
                        <small>
                          {[
                            day
                              ? t("limits.ofToday", { used: formatNumber(m.used), cap: formatNumber(day) })
                              : m.perDay === -1
                                ? t("limits.noDaily")
                                : t("limits.today", { used: formatNumber(m.used) }),
                            typeof m.perMinute === "number" && m.perMinute > 0
                              ? t("limits.perMinute", { n: formatNumber(m.perMinute) })
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </div>
                    );
                  })}
                  <small className="muted">{t("limits.geminiNote", { brand })}</small>
                </>
              ) : (
                <small className="muted">{t("limits.geminiNone")}</small>
              ))}
          </div>
        )}
        {o && (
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
        )}
        {l.unknown.map((id) => (
          <div className="lim" key={id}>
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
        ))}
        {nothing && (
          <div className="lim">
            <small className="muted">{t("limits.nothing")}</small>
          </div>
        )}
      </div>
      <div className="row">
        <button className="link-btn" disabled={loading} onClick={() => load(true)}>
          <RefreshCw className={loading ? "spin" : ""} /> {loading ? t("lsp.loading") : t("common:actions.refresh")}
        </button>
        <span className="muted" style={{ fontSize: ".86em" }}>
          {t("limits.local")}
        </span>
      </div>
    </>
  );
}
