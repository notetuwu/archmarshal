// The question's rows, appended to the end of the conversation: one question of the step, its answers to pick from
// (by click, arrow keys or number), "Other", and Skip. One answer: numbered rows, a click answers. Several: tick boxes,
// and a button that goes on with what's ticked. It grows in and shrinks away.
import { useLayoutEffect, useReducer, useRef, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import type { CodeQuestion } from "../../../shared/code";
import { EASE, resize, still, toEnd } from "./ask-motion";

/** What the dock shows: one question of the step, what's picked of it, and what a pick does. */
export interface View {
  key: string;
  q: CodeQuestion;
  at: number;
  total: number;
  chosen: string[];
  /** How many answers there are so far (their own words count as one). */
  count: number;
  other: boolean;
  note: string;
  pick: (i: number) => void;
  send: () => void;
  skip: () => void;
}

/** The question's rows, appended to the end of the conversation. It stays for a moment after the question went, to
 *  shrink away. */
export function AskDock({ view }: { view: View | null }) {
  const { t } = useTranslation("code");
  const dock = useRef<HTMLDivElement>(null);
  const kept = useRef<View | null>(view),
    was = useRef(false);
  const [, again] = useReducer((n: number) => n + 1, 0);
  if (view) kept.current = view;
  const shown = view || kept.current,
    open = !!view;
  useLayoutEffect(() => {
    const el = dock.current;
    if (!el || open === was.current) return;
    was.current = open;
    for (const a of el.getAnimations()) a.cancel();
    el.classList.remove("moving", "closing");
    if (open) {
      // The question is appended to the conversation: bring it into view, whatever the chat was scrolled to.
      toEnd(el);
      if (!still(el))
        resize(el, true).onfinish = () => {
          el.classList.remove("moving");
          toEnd(el);
        };
      // Ready for the keyboard, unless they're busy somewhere else.
      if (window.innerWidth > 900 && document.activeElement === document.body)
        el.querySelector<HTMLElement>(".cp-opt")?.focus({ preventScroll: true });
      return;
    }
    const gone = () => {
      kept.current = null;
      again();
    };
    if (still(el)) return gone();
    el.classList.add("closing");
    resize(el, false).onfinish = gone;
  }, [open]);
  // The answers come up one after another: when it opens, and with each next question (which may make it taller).
  const key = open ? shown?.key : "";
  useLayoutEffect(() => {
    const el = dock.current;
    if (!el || !key || still(el)) return;
    [...el.querySelectorAll<HTMLElement>(".cp-ask-head, .cp-opt")].forEach((row, i) =>
      row.animate(
        [
          { opacity: 0, transform: "translateY(14px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 260, delay: 50 + i * 45, easing: EASE, fill: "backwards" },
      ),
    );
    toEnd(el);
  }, [key]);
  if (!shown) return null;
  const { q, chosen, other, pick } = shown,
    n = q.options.length + 1;
  const row = (i: number, text: ReactNode, on: boolean, last = false) => (
    <button
      type="button"
      key={i}
      className={`cp-opt${last ? " other" : ""}${on ? " on" : ""}`}
      role={q.multi ? "checkbox" : "radio"}
      aria-checked={on}
      onClick={() => pick(i)}
    >
      {q.multi ? <span className="cp-opt-box" /> : <span className="cp-opt-n">{i + 1}</span>}
      <span className="cp-opt-text">{text}</span>
      {!q.multi && !last && <ArrowRight />}
    </button>
  );
  const skip = (
    <button type="button" className="link-btn cp-ask-skip" title={t("stepsAsk.skipTip")} onClick={shown.skip}>
      {t("stepsAsk.skip")}
    </button>
  );
  return (
    <div
      className={`cp-ask${q.multi ? " multi" : ""}`}
      ref={dock}
      onKeyDown={(e) => {
        const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(".cp-opt")],
          at = rows.indexOf(document.activeElement as HTMLElement);
        const num = /^[1-9]$/.test(e.key) ? +e.key - 1 : -1;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          rows[(Math.max(0, at) + (e.key === "ArrowDown" ? 1 : n - 1)) % n]?.focus();
        } else if (num >= 0 && num < n) {
          e.preventDefault();
          rows[num]?.focus();
          pick(num);
        }
        // Enter on a row picks it (the button does that itself); with something ticked, it goes on with that.
        else if (e.key === "Enter" && q.multi && at >= 0 && shown.count) {
          e.preventDefault();
          shown.send();
        }
      }}
    >
      <div className="cp-ask-head">
        {shown.total > 1 && (
          <span className="cp-ask-at">{t("stepsAsk.progress", { at: shown.at + 1, count: shown.total })}</span>
        )}
        <b className="cp-ask-q">{q.q}</b>
        {!q.multi && skip}
      </div>
      <div className="cp-ask-list" role={q.multi ? "group" : "radiogroup"} aria-label={q.q}>
        {q.options.map((o, i) =>
          row(
            i,
            <>
              {o.label}
              {o.description && <small>{o.description}</small>}
            </>,
            chosen.includes(o.label),
          ),
        )}
        {row(
          n - 1,
          <Trans t={t} i18nKey="stepsAsk.other" components={{ hint: <span className="hint" /> }} />,
          other,
          true,
        )}
      </div>
      {q.multi && (
        <div className="cp-ask-foot">
          <span className="hint" aria-live="polite">
            {shown.count ? t("stepsAsk.picked", { count: shown.count }) : t("stepsAsk.pickAny")}
          </span>
          {skip}
          <button type="button" className="btn small primary" disabled={!shown.count} onClick={shown.send}>
            {shown.at + 1 < shown.total ? t("stepsAsk.next") : t("stepsAsk.send")}
          </button>
        </div>
      )}
      {shown.note && <div className="steps-note">{shown.note}</div>}
    </div>
  );
}
