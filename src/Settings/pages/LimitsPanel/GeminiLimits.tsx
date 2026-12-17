// Settings → Usage and limits, a Gemini key's: its tier, the Google Cloud project to ask, and each model's limits.
import { useTranslation } from "react-i18next";
import { put } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import { tone, type Limits } from "./limits";

export function GeminiLimits({
  g,
  brand,
  project,
  setProject,
  load,
}: {
  g: NonNullable<Limits["gemini"]>;
  brand: string;
  project: string | null;
  setProject: (p: string | null) => void;
  load: (fresh?: boolean) => unknown;
}) {
  const { t } = useTranslation("settings");
  return (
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
                  <i>{day > 0 && <em className={tone(percent)} style={{ width: `${Math.min(100, percent)}%` }} />}</i>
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
  );
}
