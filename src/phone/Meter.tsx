// The circle in the phone's top bar, beside the chat's menu, and the sheet it opens. For a model on this computer or the
// person's network: how full its context is with this chat (and summarizing it now). For one over the internet: how
// much of its plan or key is used (the Claude plan's limits, a Gemini model's requests today, an OpenRouter key's
// credit; server/limits.ts), with the context under it, as the Claude app shows it.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, RefreshCw, X } from "lucide-react";
import type { ContextUse, ModelInfo } from "../../shared/types";
import { api } from "../api";
import { formatDateTime, formatNumber, formatTime } from "../i18n/format";
import { tokensShort } from "../ContextRing";
import { useSheetPull } from "./gestures";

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
const when = (at: number) =>
  new Date(at).toDateString() === new Date().toDateString()
    ? formatTime(at)
    : formatDateTime(at, { weekday: "short", hour: "2-digit", minute: "2-digit" });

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

export function MeterButton({
  percent,
  usage,
  onOpen,
}: {
  percent: number | null;
  usage: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation("common");
  if (percent === null) return null;
  const p = Math.round(percent),
    tone = p >= 100 ? "out" : p >= 80 ? "near" : "";
  return (
    <button
      type="button"
      className={`ph-meter ${tone}`}
      aria-label={usage ? t("phone.meter.usageAria", { percent: p }) : t("phone.meter.contextAria", { percent: p })}
      onClick={onOpen}
    >
      <svg viewBox="0 0 36 36">
        <circle cx="18" cy="18" r="15" className="track" />
        <circle
          cx="18"
          cy="18"
          r="15"
          className="used"
          strokeDasharray={`${Math.min(100, p) * 0.9425} 94.25`}
          transform="rotate(-90 18 18)"
        />
      </svg>
      <span>{p}</span>
    </button>
  );
}

export function MeterSheet({
  m,
  ring,
  onClose,
}: {
  m: ReturnType<typeof useMeter>;
  ring: Ring | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("common");
  const [loading, setLoading] = useState(false);
  const c = ring?.context,
    parts = c?.parts || [],
    all = c ? Math.max(c.window || 0, c.budget, c.used) : 1;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const sheet = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null);
  useSheetPull(sheet, body, onClose);
  return (
    <div className="ph-sheet-wrap" onClick={onClose}>
      <div
        ref={sheet}
        className="ph-sheet"
        role="dialog"
        aria-label={m.usage ? t("phone.meter.usage") : t("phone.meter.context")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ph-grip" />
        <div className="ph-sheet-head">
          <button type="button" className="ph-round" aria-label={t("actions.close")} onClick={onClose}>
            <X />
          </button>
          <b>{m.usage ? t("phone.meter.usage") : t("phone.meter.context")}</b>
          <button
            type="button"
            className="ph-round"
            aria-label={t("phone.meter.refresh")}
            onClick={async () => {
              setLoading(true);
              await m.load(true);
              setLoading(false);
            }}
          >
            {loading ? <LoaderCircle className="spin" /> : <RefreshCw />}
          </button>
        </div>
        <div ref={body} className="ph-sheet-body">
          {m.bars && (
            <div className="ph-card">
              {m.bars.map((b) => (
                <div className="ph-bar-row" key={b.name}>
                  <div className="ph-bar-top">
                    <b>{b.name}</b>
                    <span>{b.note || t("phone.meter.used", { percent: Math.round(b.percent) })}</span>
                  </div>
                  <div className={`ph-bar ${b.percent >= 100 ? "out" : b.percent >= 80 ? "near" : ""}`}>
                    <i style={{ width: `${Math.min(100, b.percent)}%` }} />
                  </div>
                  {b.resetsAt && <small>{t("phone.meter.resets", { time: when(b.resetsAt) })}</small>}
                </div>
              ))}
            </div>
          )}
          {m.usage && <div className="ph-head">{t("phone.meter.context")}</div>}
          {c && c.used > 0 ? (
            <div className="ph-card">
              <div className="ph-bar-top">
                <b>{t("phone.meter.window")}</b>
                <span>{t("phone.meter.used", { percent: Math.round(m.fill) })}</span>
              </div>
              <div className="ph-bar parts">
                {parts.map((p, i) => (
                  <i
                    key={p.name}
                    style={{ width: `${(p.tokens / all) * 100}%`, background: `var(--cx-${(i % 7) + 1})` }}
                  />
                ))}
              </div>
              <small>{t("phone.meter.tokens", { used: tokensShort(c.used), budget: tokensShort(c.budget) })}</small>
              <div className="ph-parts">
                {parts.map((p, i) => (
                  <div key={p.name}>
                    <i style={{ background: `var(--cx-${(i % 7) + 1})` }} />
                    <span>{p.name}</span>
                    <b>{tokensShort(p.tokens)}</b>
                    <small>{formatNumber(p.tokens / c.budget, { style: "percent", maximumFractionDigits: 1 })}</small>
                  </div>
                ))}
                <div>
                  <i className="free" />
                  <span>{t("phone.meter.free")}</span>
                  <b>{tokensShort(Math.max(0, c.budget - c.used))}</b>
                  <small>
                    {formatNumber(Math.max(0, c.budget - c.used) / c.budget, {
                      style: "percent",
                      maximumFractionDigits: 1,
                    })}
                  </small>
                </div>
              </div>
              <button
                type="button"
                className="btn ph-compact"
                disabled={!ring || ring.squeezing}
                onClick={() => ring?.compact()}
              >
                {ring?.squeezing ? <LoaderCircle className="spin" /> : null} {t("phone.meter.compact")}
              </button>
              <small className="ph-note">{t("phone.meter.compactHint")}</small>
            </div>
          ) : (
            <div className="ph-card">
              <span className="muted">{t("phone.meter.empty")}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
