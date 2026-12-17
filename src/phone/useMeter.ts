// What the phone's circle shows: the plan's or key's limits this model uses up (server/limits/), read every five
// minutes for a model over the internet, else how full the chat's context is.
import { useCallback, useEffect, useState } from "react";
import type { ContextUse, ModelInfo } from "../../shared/types";
import { api } from "../api";
import { formatNumber } from "../i18n/format";

export interface Ring {
  context: ContextUse | null;
  squeezing: boolean;
  compact: () => void;
}
interface Bar {
  name: string;
  percent: number;
  resetsAt?: number;
  note?: string;
}
interface Limits {
  claude: { usage: { limits: { name: string; percent: number; resetsAt?: number; model?: string }[] } | null } | null;
  gemini: {
    limits: { models: { model: string; perDay?: number | { limit: number }; used: number }[]; resetsAt: number } | null;
  } | null;
  openrouter: { used: number; cap: number | null } | { note: string } | null;
}

/** What of the plan or key this model uses up, as bars; null: nothing known of it. */
function barsOf(l: Limits, m: ModelInfo): Bar[] | null {
  if (m.providerId === "claude-code")
    return l.claude?.usage?.limits.length
      ? l.claude.usage.limits.map((x) => ({ name: x.name, percent: x.percent, resetsAt: x.resetsAt }))
      : null;
  if (m.providerId === "gemini") {
    const g = l.gemini?.limits,
      x = g?.models.find((y) => y.model === m.id.slice(m.id.indexOf("::") + 2)),
      per = typeof x?.perDay === "number" ? x.perDay : x?.perDay?.limit;
    return x && per
      ? [
          {
            name: x.model,
            percent: (x.used / per) * 100,
            resetsAt: g!.resetsAt,
            note: `${formatNumber(x.used)} / ${formatNumber(per)}`,
          },
        ]
      : null;
  }
  if (m.providerId === "openrouter" && l.openrouter && !("note" in l.openrouter) && l.openrouter.cap)
    return [{ name: "OpenRouter", percent: (l.openrouter.used / l.openrouter.cap) * 100 }];
  return null;
}

export function useMeter(model: ModelInfo | undefined, ring: Ring | null) {
  const online = model?.place === "online";
  const [limits, setLimits] = useState<Limits | null>(null);
  const load = useCallback(
    (fresh = false) =>
      online ? api<Limits>(`/api/limits${fresh ? "?fresh=1" : ""}`).then(setLimits, () => {}) : Promise.resolve(),
    [online],
  );
  useEffect(() => {
    void load();
    if (!online) return;
    const t = setInterval(() => void load(), 5 * 60_000);
    return () => clearInterval(t);
  }, [load, online]);
  const bars = online && limits && model ? barsOf(limits, model) : null;
  const c = ring?.context,
    fill = c && c.budget > 0 ? Math.min(100, (c.used / c.budget) * 100) : 0;
  // The circle: the fullest of the plan's limits, else how full the context is.
  const percent = bars ? Math.max(...bars.map((b) => b.percent)) : c && c.used > 0 ? fill : null;
  return { usage: !!bars, bars, percent, fill, load };
}
