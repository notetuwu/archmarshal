// Code mode: a question the harness asks, with answers to pick from. It's appended to the conversation, at the end of
// the chat, and the chat scrolls to it when the question arrives. An answer picked is sent at once, several with Send;
// writing in the message box instead picks "Other", and Enter sends their own words as the answer. Several questions
// come one after another, and the answers go to the server together.
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import type { CodeApproval, CodeQuestion, CodeStep } from "../../shared/code";
import { post } from "../api";

/** How the box grows to hold a question and shrinks again: quick to start, settling gently. */
const EASE = "cubic-bezier(.2, .8, .2, 1)",
  OPEN = 320,
  CLOSE = 180;
/** Nothing to animate while the chat isn't on screen, or when they've asked for less motion. */
const still = (dock: HTMLElement) => !dock.offsetHeight || matchMedia("(prefers-reduced-motion: reduce)").matches;
/** From shut to as tall as it is (or back): the box's top edge moves, since its foot stays where it is. */
function resize(dock: HTMLElement, opening: boolean) {
  const shut = { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "0px", opacity: 0 };
  const style = getComputedStyle(dock);
  const full = {
    height: `${dock.offsetHeight}px`,
    paddingTop: style.paddingTop,
    paddingBottom: style.paddingBottom,
    marginBottom: style.marginBottom,
    opacity: 1,
  };
  dock.classList.add("moving");
  return dock.animate(opening ? [shut, full] : [full, shut], {
    duration: opening ? OPEN : CLOSE,
    easing: EASE,
    fill: opening ? "none" : "forwards",
  });
}

/** What the dock shows: one question of the step, what's picked of it, and what a pick does. */
interface View {
  key: string;
  q: CodeQuestion;
  at: number;
  total: number;
  chosen: string[];
  other: boolean;
  note: string;
  pick: (i: number) => void;
  send: () => void;
  skip: () => void;
}

/** Brings the end of the conversation — where the question is appended — into view, however far up it was read. */
function toEnd(el: HTMLElement) {
  const log = el.closest<HTMLElement>(".chat-log");
  if (!log) return;
  log.scrollTo({
    top: log.scrollHeight,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

/** The question's rows, appended to the end of the conversation. It stays for a moment after the question went, to
 *  shrink away. */
function AskDock({ view }: { view: View | null }) {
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
      <span className="cp-opt-n">{i + 1}</span>
      <span className="cp-opt-text">{text}</span>
      <Check />
    </button>
  );
  return (
    <div
      className="cp-ask"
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
        // Enter on a row picks it (the button does that itself); with several ticked, it sends them.
        else if (e.key === "Enter" && q.multi && chosen.length) {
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
        <span className="hint">{q.multi ? t("stepsAsk.pickAny") : t("stepsAsk.pickOne")}</span>
        <button type="button" className="link-btn cp-ask-skip" title={t("stepsAsk.skipTip")} onClick={shown.skip}>
          {t("stepsAsk.skip")}
        </button>
      </div>
      <div className="cp-ask-list" role="group" aria-label={q.q}>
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
      {shown.note && <div className="steps-note">{shown.note}</div>}
    </div>
  );
}

/** The step that asks a question right now (`step`, or none): what's picked, and where the answers go.
 *  `dock` is appended to the end of the conversation (the chat scrolls to it); `submit()` is what Send and Enter do
 *  while a question is open (true: it was taken as the answer, so no new message is sent); `open`: a question is
 *  waiting. */
export function useStepsAsk({
  step,
  chatId,
  text,
  setText,
  box,
}: {
  step: CodeStep | null;
  chatId: string | null;
  text: string;
  setText: (t: string) => void;
  box: RefObject<HTMLTextAreaElement | null>;
}) {
  const { t } = useTranslation("code");
  const [at, setAt] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [other, setOther] = useState(false);
  const [sent, setSent] = useState<CodeStep | null>(null);
  const [note, setNote] = useState("");
  const got = useRef<Record<string, string>>({});
  const stepId = step?.id || "";
  useEffect(() => {
    setAt(0);
    setChosen([]);
    setOther(false);
    setNote("");
    got.current = {};
  }, [stepId]);
  const qs = step?.questions || [],
    q = step && sent !== step ? qs[Math.min(at, qs.length - 1)] : undefined;
  // Something written in the box is their own answer; the box emptied again is none.
  const has = !!text.trim(),
    single = !!q && !q.multi;
  useEffect(() => {
    if (!stepId) return;
    setOther(has);
    if (has && single) setChosen([]);
  }, [has, single, stepId, at]);

  async function tell(said: Omit<CodeApproval, "chatId" | "stepId">) {
    if (!step) return;
    if (!chatId) return setNote(t("approval.unsaved"));
    setSent(step);
    setNote("");
    try {
      const r = await post<{ ok: boolean }>("/api/code/approve", {
        chatId,
        stepId: step.id,
        ...said,
      } satisfies CodeApproval);
      if (!r.ok) {
        setSent(null);
        setNote(t("approval.expired"));
      }
    } catch (e) {
      setSent(null);
      setNote(t("approval.error", { error: (e as Error).message }));
    }
  }
  /** This question is answered: on to the next, or, after the last, all the answers are sent. */
  function finish(value: string) {
    if (!q) return;
    got.current = { ...got.current, [q.q]: value };
    setChosen([]);
    setOther(false);
    setText("");
    if (at + 1 < qs.length) setAt(at + 1);
    else tell({ allow: true, answers: got.current });
  }
  function pick(i: number) {
    if (!q) return;
    if (i >= q.options.length) {
      if (!other) box.current?.focus();
      setOther(!other);
      if (!q.multi) setChosen([]);
      return;
    }
    const value = q.options[i].label;
    if (!q.multi) return finish(value);
    setChosen((now) => (now.includes(value) ? now.filter((v) => v !== value) : [...now, value]));
  }
  const typed = text.trim(),
    answer = [...chosen, ...(typed ? [typed] : [])].join(", ");
  const send = () => {
    if (answer) finish(answer);
  };
  const view: View | null = q
    ? {
        key: `${stepId}.${at}`,
        q,
        at,
        total: qs.length,
        chosen,
        other,
        note,
        pick,
        send,
        skip: () => tell({ allow: false }),
      }
    : null;
  return {
    dock: <AskDock view={view} />,
    open: !!q,
    waiting: !!step,
    canSend: !!answer,
    submit: () => {
      if (!step) return false;
      send();
      return true;
    },
  };
}

/** In the trail, under a question's step: each question, and what was answered (or that it waits, or was skipped). */
export function StepsAnswers({ step }: { step: CodeStep }) {
  const { t } = useTranslation("code");
  return (
    <div className="steps-asked">
      {(step.questions || []).map((q, i) => {
        const a = step.answers?.[q.q];
        return (
          <div key={i} className="cp-ask-done">
            <span className="cp-ask-q">{q.q}</span>
            {a ? (
              <span className="cp-ask-answer">
                <Check /> {a}
              </span>
            ) : (
              <span className="cp-ask-answer none">
                {step.status === "asking"
                  ? t("stepsAsk.waiting")
                  : step.status === "running"
                    ? t("stepsAsk.asking")
                    : t("stepsAsk.notAnswered")}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
