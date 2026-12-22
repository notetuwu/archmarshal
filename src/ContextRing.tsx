// The ring in the message box: how full the model's context is with this chat. A click summarizes the older messages
// now, rather than when it's full (as the trip planner's ring does). What fills it (the instructions, the tools, the
// messages, what the steps brought back…) is a box above the ring that the /context command opens. In code mode the numbers are Claude Code's own (what its /context shows);
// in an ordinary chat they are estimated here.
import "./context-ring.css";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ContextUse } from "../shared/types";

interface Props {
  context: ContextUse;
  busy: boolean;
  squeezing: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Summarize now. */
  onCompact: () => void;
}

/** "3.7k", "84.1k", "967k", "1.2M"; below a thousand the number itself. */
export const tokensShort = (n: number) =>
  n >= 999_500
    ? `${(n / 1_000_000).toFixed(n >= 9_950_000 ? 0 : 1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(n >= 99_950 ? 0 : 1)}k`
      : String(Math.round(n));
const percent = (n: number, of: number) => {
  const p = of > 0 ? (n / of) * 100 : 0;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
};

export function ContextRing({ context, busy, squeezing, open, onOpen, onCompact }: Props) {
  const { t } = useTranslation("chat");
  const wrap = useRef<HTMLDivElement>(null);
  /** The parts opened to what they're made of (the memory files, the tools). */
  const [shown, setShown] = useState<Set<string>>(new Set());
  const fill = Math.min(1, context.used / context.budget);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) onOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onOpen(false);
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // It opens upward and never leaves the window: shifted back when it's wider than the room to its right.
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const fit = () => {
      const menu = wrap.current?.querySelector<HTMLElement>(".menu");
      if (!menu || !wrap.current) return;
      const r = wrap.current.getBoundingClientRect();
      menu.style.setProperty("--menu-room", `${Math.max(r.top - 8, 160)}px`);
      const over = r.left + menu.offsetWidth - (window.innerWidth - 8);
      menu.style.setProperty("--menu-left", `${-Math.min(r.left - 8, Math.max(0, over))}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);

  const parts = context.parts || [],
    counted = parts.reduce((n, p) => n + p.tokens, 0);
  // (While a turn works the total grows before its parts are counted again.)
  const since = context.used - counted > context.budget / 200 ? context.used - counted : 0;
  const rows = [
    ...parts.map((p, i) => ({ ...p, colour: `var(--cx-${(i % 7) + 1})` })),
    ...(since ? [{ name: t("context.since"), tokens: since, colour: "var(--muted)", of: undefined }] : []),
  ];
  const free = Math.max(0, context.budget - context.used),
    all = Math.max(context.window || 0, context.budget, context.used);
  const toggle = (name: string) =>
    setShown((now) => {
      const next = new Set(now);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  return (
    <div className="menu-wrap cx-wrap" ref={wrap}>
      <button
        type="button"
        // (Its colour says how full: context-ring.css.)
        style={{ "--fill": fill } as CSSProperties}
        className={`cp-tool cp-ring${fill >= 0.8 ? " full" : ""}${open ? " open" : ""}`}
        disabled={busy || squeezing}
        onClick={() => {
          onOpen(false);
          onCompact();
        }}
        title={t("context.tip", { percent: percent(context.used, context.budget) })}
      >
        {squeezing ? (
          <LoaderCircle className="spin" />
        ) : (
          <svg viewBox="0 0 20 20" className="ring">
            <circle cx="10" cy="10" r="7.5" className="track" />
            <circle
              cx="10"
              cy="10"
              r="7.5"
              className="used"
              strokeDasharray={`${fill * 47.1} 47.1`}
              transform="rotate(-90 10 10)"
            />
          </svg>
        )}
        {fill >= 0.6 && <span>{Math.round(fill * 100)}%</span>}
      </button>
      {open && (
        <div className="menu up cx-pop" role="dialog" aria-label={t("context.aria")}>
          <div className="menu-head">
            <span>{t("context.title")}</span>
            <small>
              {t("context.tokens", { used: tokensShort(context.used), budget: tokensShort(context.budget) })} ·{" "}
              {percent(context.used, context.budget)}
            </small>
          </div>
          <div className="cx-bar" aria-hidden="true">
            {rows.map((p) => (
              <i key={p.name} style={{ width: `${(p.tokens / all) * 100}%`, background: p.colour }} />
            ))}
            {all > context.budget && (
              <b style={{ left: `${(context.budget / all) * 100}%` }} title={t("context.limitTip")} />
            )}
          </div>
          <div className="menu-list cx-list">
            {rows.map((p) => (
              <div key={p.name} className="cx-part">
                <button
                  type="button"
                  className="cx-row"
                  disabled={!p.of?.length}
                  aria-expanded={p.of?.length ? shown.has(p.name) : undefined}
                  onClick={() => toggle(p.name)}
                >
                  <i style={{ background: p.colour }} />
                  <span className="grow">{p.name}</span>
                  {p.of?.length ? <ChevronRight className={shown.has(p.name) ? "open" : ""} /> : null}
                  <span className="cx-n">{tokensShort(p.tokens)}</span>
                  <span className="cx-p">{percent(p.tokens, context.budget)}</span>
                </button>
                {p.of &&
                  shown.has(p.name) &&
                  p.of.map((o) => (
                    <div key={o.name} className="cx-row cx-sub">
                      <i />
                      <span className="grow" title={o.name}>
                        {o.name}
                      </span>
                      <span className="cx-n">{tokensShort(o.tokens)}</span>
                      <span className="cx-p">{percent(o.tokens, context.budget)}</span>
                    </div>
                  ))}
              </div>
            ))}
            {!rows.length && (
              <div className="cx-row cx-none">
                <i />
                <span className="grow">{t("context.notCounted")}</span>
              </div>
            )}
            <div className="cx-row cx-free">
              <i />
              <span className="grow">{t("context.free")}</span>
              <span className="cx-n">{tokensShort(free)}</span>
              <span className="cx-p">{percent(free, context.budget)}</span>
            </div>
          </div>
          <p className="cx-about">
            {context.harness ? t("context.byClaudeCode") : t("context.estimated")} {t("context.auto")}
          </p>
        </div>
      )}
    </div>
  );
}
