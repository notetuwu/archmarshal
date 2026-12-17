// The sheet the phone's circle opens: the plan's or key's limits as bars, and the context with what fills it and
// the button that summarizes it.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, RefreshCw, X } from "lucide-react";
import { formatDateTime, formatNumber, formatTime } from "../i18n/format";
import { tokensShort } from "../ContextRing";
import { useSheetPull } from "./useSheetPull";
import type { Ring, useMeter } from "./useMeter";

const when = (at: number) =>
  new Date(at).toDateString() === new Date().toDateString()
    ? formatTime(at)
    : formatDateTime(at, { weekday: "short", hour: "2-digit", minute: "2-digit" });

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
