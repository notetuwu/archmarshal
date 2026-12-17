// Settings → Usage and limits: how much of each connected AI is left. The Claude plan's limits as Claude
// Code reports them (bars, and when each starts afresh), a Gemini key's exact limits per model, an OpenRouter key's
// credit. Models on this computer have none.
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import type { Limits } from "./limits";
import { ClaudeLimits } from "./ClaudeLimits";
import { GeminiLimits } from "./GeminiLimits";
import { OpenRouterLimits, UnknownLimits } from "./OtherLimits";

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
        {c && <ClaudeLimits c={c} />}
        {g && <GeminiLimits g={g} brand={brand} project={project} setProject={setProject} load={load} />}
        {o && <OpenRouterLimits o={o} />}
        {l.unknown.map((id) => (
          <UnknownLimits key={id} id={id} />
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
