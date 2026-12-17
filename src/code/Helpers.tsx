// The helpers of a chat in code mode (the harness's Task tool), as Claude Code shows its agents: a pill in the message
// box that says how many there are, and a map that opens from it. The chat is at the left, each helper at the right
// with how long it took and how many tokens it used; a click on a helper shows what it reported, what it was told and
// the steps it took. In the answer, each helper is a card of its own (HelperStep): what it's called, what it was told,
// and what it's doing right now, as Claude Code's VS Code extension shows its agents.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { formatNumber } from "../i18n/format";
import { ArrowLeft, Ban, Bot, ChevronRight, LoaderCircle, TriangleAlert, X } from "lucide-react";
import type { CodeStep } from "../../shared/code";
import type { ChatMessage, ContextUse } from "../../shared/types";
import { tokensShort } from "../ContextRing";
import { StepsCode } from "./StepsCode";

export interface Helper {
  step: CodeStep;
  steps: CodeStep[];
  /** The model of the answer it was started in. */ model: string;
}

export const isHelper = (s: CodeStep) => s.kind === "agent" && (s.tool === "Task" || s.tool === "Agent");
/** A helper shown as its card in the answer: any but one that waits for the person's OK (that stays the usual step). */
export const helperCard = (s: CodeStep) => isHelper(s) && s.status !== "asking";

/** The chat's helpers and its map, for the cards in the answers and the pill: `at` is what the map shows (null: it's
 *  shut, "": all the helpers, an id: that helper). */
export interface HelperMapValue {
  helpers: Helper[];
  at: string | null;
  open: (at: string | null) => void;
  here?: boolean;
}
export const HelperMapHost = createContext<HelperMapValue>({ helpers: [], at: null, open: () => {} });
export function useHelperMap(helpers: Helper[]): HelperMapValue {
  const [at, open] = useState<string | null>(null);
  return useMemo(() => ({ helpers, at, open, here: true }), [helpers, at]);
}
/** A step a helper took: shown with its helper, not in the answer's own list (unless it waits for the person). */
export const ofHelper = (s: CodeStep) => !!s.parent && s.status !== "asking";

/** The helpers of a conversation, in the order they were started, each with its own steps. */
export function helpersOf(messages: Pick<ChatMessage, "role" | "parts" | "model">[]): Helper[] {
  const out: Helper[] = [],
    by = new Map<string, Helper>();
  for (const m of messages)
    for (const p of m.parts || []) {
      if (p.type !== "code") continue;
      if (isHelper(p)) {
        const h = { step: p, steps: [], model: m.model || "" };
        by.set(p.id, h);
        out.push(h);
      } else if (p.parent) by.get(p.parent)?.steps.push(p);
    }
  return out;
}

/** "3.2s", "49s", "2m 4s", "1h 12m" (as the language writes them). */
function took(ms: number) {
  const s = ms / 1000,
    u = (n: number, unit: string, digits = 0) =>
      formatNumber(n, { style: "unit", unit, unitDisplay: "narrow", maximumFractionDigits: digits });
  if (s < 10) return u(s, "second", 1);
  if (s < 60) return u(Math.round(s), "second");
  if (s < 3600) return `${u(Math.floor(s / 60), "minute")} ${u(Math.round(s % 60), "second")}`;
  return `${u(Math.floor(s / 3600), "hour")} ${u(Math.round((s % 3600) / 60), "minute")}`;
}
const stateOf = (s: CodeStep) =>
  s.status === "running" || s.status === "asking" ? "working" : s.status === "done" ? "done" : "failed";
// (Words made where they're shown: these run in render.)
const words = (s: CodeStep) =>
  stateOf(s) === "working"
    ? i18n.t("code:helpers.state.working")
    : s.status === "done"
      ? i18n.t("code:helpers.state.done")
      : s.status === "denied"
        ? i18n.t("code:helpers.state.denied")
        : s.note === "Stopped"
          ? i18n.t("code:helpers.state.stopped")
          : i18n.t("code:helpers.state.failed");
const nameOf = (h: Helper, i: number) => h.step.name || i18n.t("code:helpers.name", { n: i + 1 });
const facts = (h: Helper) =>
  [
    h.step.ms != null && stateOf(h.step) !== "working" ? took(h.step.ms) : "",
    h.step.tokens ? i18n.t("code:helpers.tokens", { tokens: tokensShort(h.step.tokens) }) : "",
    h.steps.length ? i18n.t("code:helpers.steps", { count: h.steps.length }) : "",
  ]
    .filter(Boolean)
    .join(" · ");

interface Props {
  helpers: Helper[];
  title: string;
  modelName: (id: string) => string;
  model: string;
  context: ContextUse | null;
}

/** The pill in the message box's tools row; nothing while the chat has no helpers. */
export function HelpersPill(p: Props) {
  const { t } = useTranslation("code");
  // The map is the chat's (a helper's card opens it too); without a chat around it, the pill's own.
  const map = useContext(HelperMapHost),
    [own, setOwn] = useState<string | null>(null);
  const at = map.here ? map.at : own,
    setAt = map.here ? map.open : setOwn;
  if (!p.helpers.length) return null;
  const working = p.helpers.filter((h) => stateOf(h.step) === "working").length,
    n = p.helpers.length;
  return (
    <>
      <button
        type="button"
        className={`cp-tool cp-helpers${working ? " on" : ""}`}
        aria-haspopup="dialog"
        onClick={() => setAt("")}
        title={t("helpers.pillTip")}
      >
        <i className={working ? "work" : ""} />
        <span>{working ? t("helpers.pillWorking", { working, count: n }) : t("helpers.pill", { count: n })}</span>
      </button>
      {at !== null && <HelperMap {...p} start={at} onClose={() => setAt(null)} />}
    </>
  );
}

function HelperMap({
  helpers,
  title,
  modelName,
  model,
  context,
  start,
  onClose,
}: Props & { start: string; onClose: () => void }) {
  const { t } = useTranslation("code");
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<string | null>(start || null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const shown = useMemo(() => helpers.findIndex((h) => h.step.id === at), [helpers, at]);
  const h = shown >= 0 ? helpers[shown] : null;
  // On the body: the message box is a form, and a dialog in it would send with Enter.
  return createPortal(
    <dialog
      ref={dialog}
      className="dialog wide helpers"
      onClose={onClose}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === dialog.current) dialog.current?.close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && h) {
          e.preventDefault();
          e.stopPropagation();
          setAt(null);
        }
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          {h && (
            <button type="button" className="icon-btn" title={t("helpers.backTip")} onClick={() => setAt(null)}>
              <ArrowLeft />
            </button>
          )}
          <h3 title={h ? nameOf(h, shown) : undefined}>
            {h ? (
              <>
                <i className={`hp-dot ${stateOf(h.step)}`} /> {nameOf(h, shown)}
              </>
            ) : (
              t("helpers.title")
            )}
          </h3>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.close")}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {!h ? (
          <>
            <p className="hp-lead">{t("helpers.pill", { count: helpers.length })}</p>
            <div className="hp-map">
              <div className="hp-node hp-main">
                <b>
                  <i className={`hp-dot ${helpers.some((x) => stateOf(x.step) === "working") ? "working" : "done"}`} />{" "}
                  <span>{title || t("helpers.thisChat")}</span>
                </b>
                <small>
                  {[modelName(model), context ? t("helpers.context", { tokens: tokensShort(context.used) }) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
              <div className="hp-list">
                {helpers.map((x, i) => (
                  <button type="button" key={x.step.id} className="hp-node" onClick={() => setAt(x.step.id)}>
                    <b>
                      <i className={`hp-dot ${stateOf(x.step)}`} /> <span>{nameOf(x, i)}</span>
                    </b>
                    <small>
                      {stateOf(x.step) === "working" ? (
                        <span className="dots">{t("helpers.state.working")}</span>
                      ) : (
                        facts(x) || words(x.step)
                      )}
                    </small>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="hp-one">
            <p className="hp-lead">
              {[
                words(h.step),
                h.step.agent,
                h.model && modelName(h.model) !== h.step.agent
                  ? t("helpers.startedBy", { model: modelName(h.model) })
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              {facts(h) && (
                <>
                  <br />
                  {facts(h)}
                </>
              )}
            </p>
            {h.step.note && h.step.status !== "done" && <p className="hp-lead warn">{h.step.note}</p>}
            {h.step.output?.trim() ? (
              <div className="md hp-report">
                <Markdown remarkPlugins={[remarkGfm]}>{h.step.output.trim()}</Markdown>
              </div>
            ) : (
              <p className="hp-lead">
                {stateOf(h.step) === "working" ? t("helpers.noReportYet") : t("helpers.noReport")}
              </p>
            )}
            {h.step.prompt && (
              <details className="hp-more">
                <summary>{t("helpers.prompt")}</summary>
                <pre>{h.step.prompt.trim()}</pre>
              </details>
            )}
            <details className="hp-more" open={stateOf(h.step) === "working"}>
              <summary>{t("helpers.stepsTitle", { count: h.steps.length })}</summary>
              {h.steps.length ? (
                <div className="trail steps-trail">
                  {h.steps.map((s) => (
                    <StepsCode key={s.id} step={s} fresh={false} />
                  ))}
                </div>
              ) : (
                <p className="hp-lead">
                  {stateOf(h.step) === "working" ? t("helpers.noStepsYet") : t("helpers.noSteps")}
                </p>
              )}
            </details>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

/** A helper in the answer, as Claude Code's VS Code extension shows an agent: its name, what it was told (its first
 *  lines; a click shows all), and a line that follows it: the step it is on while it works, then how long it took,
 *  its tokens and steps, or that it failed; with a way to open it in the map. `compact`: it's a line of its own
 *  (finished, among many, or the answer is through), opened with a click. */
export function HelperStep({ step: s, fresh, compact }: { step: CodeStep; fresh: boolean; compact: boolean }) {
  const { t } = useTranslation("code");
  const map = useContext(HelperMapHost);
  const at = map.helpers.findIndex((x) => x.step.id === s.id),
    h: Helper = map.helpers[at] || { step: s, steps: [], model: "" };
  const state = stateOf(s),
    working = state === "working",
    failed = state === "failed";
  // Folded or open by hand wins over what the trail says; one at work is always open.
  const [hand, setHand] = useState<boolean | null>(null);
  const one = !working && (hand ?? compact);
  const [all, setAll] = useState(false);
  // (While its call is still arriving it has no name yet: "Helper" alone, not "Helper Helper 4".)
  const name = s.name || (working ? "" : nameOf(h, Math.max(0, at))),
    told = (s.prompt || "").trim();
  const now = h.steps.findLast((x) => x.status === "running" || x.status === "asking") || h.steps.at(-1);
  const line = working ? (
    now ? (
      <>
        <span className="hp-status-what">
          {now.status === "asking" ? t("helpers.now.asking") : t("helpers.now.working")}
        </span>{" "}
        <span className={now.status === "running" ? "dots" : ""}>{now.label}</span>
      </>
    ) : (
      <span className="dots">{t("helpers.now.starting")}</span>
    )
  ) : (
    <>
      {[words(s), facts(h)].filter(Boolean).join(" · ")}
      {failed && s.note && s.note !== "Stopped" ? <> · {s.note}</> : null}
    </>
  );
  const toggle = () => {
    if (!working) setHand(!one);
  };
  return (
    <div
      className={`trail-step steps-step hp-step k-agent ${s.status}${working ? " now" : ""}${failed ? " error" : ""}${one ? " one" : ""}${fresh ? " fresh" : ""}`}
    >
      <span className="trail-dot">
        {working ? (
          <LoaderCircle className="spin" />
        ) : s.status === "denied" ? (
          <Ban />
        ) : failed ? (
          <TriangleAlert />
        ) : (
          <Bot />
        )}
      </span>
      <div className="trail-body steps-body">
        <div
          className={`steps-line hp-head${working ? "" : " can"}${one ? "" : " open"}`}
          onClick={working ? undefined : toggle}
        >
          {working ? (
            <span className="hp-kind">{t("helpers.kind")}</span>
          ) : (
            <button
              type="button"
              className="hp-kind"
              aria-expanded={!one}
              title={one ? t("helpers.expandTip") : t("helpers.collapseTip")}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
            >
              {t("helpers.kind")}
            </button>
          )}
          {name && (
            <span className="hp-name" title={name}>
              {name}
            </span>
          )}
          {s.agent && !one && <small className="steps-note-in">{s.agent}</small>}
          {one && <small className="steps-note-in hp-facts">{s.status === "done" ? facts(h) || line : line}</small>}
          <span className="steps-fill" />
          {!working && <ChevronRight className="steps-chev" aria-hidden="true" />}
        </div>
        {!one && (
          <>
            {told && (
              <div
                className={`steps-card hp-told${all ? " all" : ""}`}
                role="button"
                tabIndex={0}
                aria-expanded={all}
                title={all ? t("helpers.lessTip") : t("helpers.moreTip")}
                onClick={() => {
                  if (!getSelection()?.toString()) setAll(!all);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setAll(!all);
                  }
                }}
              >
                <span className="hp-in" aria-label={t("helpers.prompt")}>
                  {t("helpers.in")}
                </span>
                <pre>{all ? told : told.replace(/\n\s*\n/g, "\n")}</pre>
              </div>
            )}
            <div className={`hp-status${failed ? " warn" : ""}`}>
              <i className={`hp-dot ${state}`} />
              <span className="hp-status-line" title={working && now ? now.label : undefined}>
                {line}
              </span>
              <button type="button" className="hp-open" onClick={() => map.open(s.id)}>
                {t("helpers.transcript")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
