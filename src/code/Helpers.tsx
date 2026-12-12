// The helpers of a chat in code mode (the harness's Task tool), as Claude Code shows its agents: a pill in the message
// box that says how many there are, and a map that opens from it. The chat is at the left, each helper at the right
// with how long it took and how many tokens it used; a click on a helper shows what it reported, what it was told and
// the steps it took. In the answer, each helper is a card of its own (HelperStep): what it's called, what it was told,
// and what it's doing right now, as Claude Code's VS Code extension shows its agents.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowLeft, Ban, Bot, ChevronRight, LoaderCircle, TriangleAlert, X } from "lucide-react";
import type { CodeStep } from "../../shared/code";
import type { ChatMessage, ContextUse } from "../../shared/types";
import { tokensShort } from "../ContextRing";
import { StepsCode } from "./StepsCode";

export interface Helper { step: CodeStep; steps: CodeStep[]; /** The model of the answer it was started in. */ model: string }

export const isHelper = (s: CodeStep) => s.kind === "agent" && (s.tool === "Task" || s.tool === "Agent");
/** A helper shown as its card in the answer: any but one that waits for the person's OK (that stays the usual step). */
export const helperCard = (s: CodeStep) => isHelper(s) && s.status !== "asking";

/** The chat's helpers and its map, for the cards in the answers and the pill: `at` is what the map shows (null: it's
 *  shut, "": all the helpers, an id: that helper). */
export interface HelperMapValue { helpers: Helper[]; at: string | null; open: (at: string | null) => void; here?: boolean }
export const HelperMapHost = createContext<HelperMapValue>({ helpers: [], at: null, open: () => {} });
export function useHelperMap(helpers: Helper[]): HelperMapValue {
  const [at, open] = useState<string | null>(null);
  return useMemo(() => ({ helpers, at, open, here: true }), [helpers, at]);
}
/** A step a helper took: shown with its helper, not in the answer's own list (unless it waits for the person). */
export const ofHelper = (s: CodeStep) => !!s.parent && s.status !== "asking";

/** The helpers of a conversation, in the order they were started, each with its own steps. */
export function helpersOf(messages: Pick<ChatMessage, "role" | "parts" | "model">[]): Helper[] {
  const out: Helper[] = [], by = new Map<string, Helper>();
  for (const m of messages) for (const p of m.parts || []) {
    if (p.type !== "code") continue;
    if (isHelper(p)) { const h = { step: p, steps: [], model: m.model || "" }; by.set(p.id, h); out.push(h); }
    else if (p.parent) by.get(p.parent)?.steps.push(p);
  }
  return out;
}

/** "3.2 s", "49 s", "2m 04s", "1h 12m". */
function took(ms: number) {
  const s = ms / 1000;
  if (s < 10) return `${s.toFixed(1)} s`;
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")}m`;
}
const stateOf = (s: CodeStep) => (s.status === "running" || s.status === "asking" ? "working" : s.status === "done" ? "done" : "failed");
const words = (s: CodeStep) => (stateOf(s) === "working" ? "Working" : s.status === "done" ? "Finished" : s.status === "denied" ? "Not allowed" : s.note === "Stopped" ? "Stopped" : "Didn't finish");
const nameOf = (h: Helper, i: number) => h.step.name || `Helper ${i + 1}`;
const facts = (h: Helper) => [h.step.ms != null && stateOf(h.step) !== "working" ? took(h.step.ms) : "", h.step.tokens ? `${tokensShort(h.step.tokens)} tokens` : "", h.steps.length ? `${h.steps.length} step${h.steps.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");

interface Props { helpers: Helper[]; title: string; modelName: (id: string) => string; model: string; context: ContextUse | null }

/** The pill in the message box's tools row; nothing while the chat has no helpers. */
export function HelpersPill(p: Props) {
  // The map is the chat's (a helper's card opens it too); without a chat around it, the pill's own.
  const map = useContext(HelperMapHost), [own, setOwn] = useState<string | null>(null);
  const at = map.here ? map.at : own, setAt = map.here ? map.open : setOwn;
  if (!p.helpers.length) return null;
  const working = p.helpers.filter((h) => stateOf(h.step) === "working").length, n = p.helpers.length;
  return (
    <>
      <button type="button" className={`cp-tool cp-helpers${working ? " on" : ""}`} aria-haspopup="dialog" onClick={() => setAt("")}
        title={`${n} helper${n === 1 ? "" : "s"} in this chat${working ? `, ${working} at work right now` : ""}. Click to see them: what each was told, what it did and what it reported.`}>
        <i className={working ? "work" : ""} /><span>{working ? `${working} of ${n} helper${n === 1 ? "" : "s"} working` : `${n} helper${n === 1 ? "" : "s"}`}</span>
      </button>
      {at !== null && <HelperMap {...p} start={at} onClose={() => setAt(null)} />}
    </>
  );
}

function HelperMap({ helpers, title, modelName, model, context, start, onClose }: Props & { start: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<string | null>(start || null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  const shown = useMemo(() => helpers.findIndex((h) => h.step.id === at), [helpers, at]);
  const h = shown >= 0 ? helpers[shown] : null;
  // On the body: the message box is a form, and a dialog in it would send with Enter.
  return createPortal(
    <dialog ref={dialog} className="dialog wide helpers" onClose={onClose} onClick={(e) => { e.stopPropagation(); if (e.target === dialog.current) dialog.current?.close(); }}
      onKeyDown={(e) => { if (e.key === "Escape" && h) { e.preventDefault(); e.stopPropagation(); setAt(null); } }}>
      <div className="dialog-in">
        <div className="dialog-head">
          {h && <button type="button" className="icon-btn" title="Back to all helpers (Esc)" onClick={() => setAt(null)}><ArrowLeft /></button>}
          <h3 title={h ? nameOf(h, shown) : undefined}>{h ? <><i className={`hp-dot ${stateOf(h.step)}`} /> {nameOf(h, shown)}</> : "Helpers"}</h3>
          <button type="button" className="icon-btn" title="Close" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        {!h ? <>
          <p className="hp-lead">{helpers.length} helper{helpers.length === 1 ? "" : "s"} · click one for what it did</p>
          <div className="hp-map">
            <div className="hp-node hp-main">
              <b><i className={`hp-dot ${helpers.some((x) => stateOf(x.step) === "working") ? "working" : "done"}`} /> <span>{title || "This chat"}</span></b>
              <small>{[modelName(model), context ? `${tokensShort(context.used)} tokens in context` : ""].filter(Boolean).join(" · ")}</small>
            </div>
            <div className="hp-list">
              {helpers.map((x, i) => (
                <button type="button" key={x.step.id} className="hp-node" onClick={() => setAt(x.step.id)}>
                  <b><i className={`hp-dot ${stateOf(x.step)}`} /> <span>{nameOf(x, i)}</span></b>
                  <small>{stateOf(x.step) === "working" ? <span className="dots">Working</span> : facts(x) || words(x.step)}</small>
                </button>
              ))}
            </div>
          </div>
        </> : (
          <div className="hp-one">
            <p className="hp-lead">{[words(h.step), h.step.agent, h.model && modelName(h.model) !== h.step.agent ? `started by ${modelName(h.model)}` : ""].filter(Boolean).join(" · ")}{facts(h) && <><br />{facts(h)}</>}</p>
            {h.step.note && h.step.status !== "done" && <p className="hp-lead warn">{h.step.note}</p>}
            {h.step.output?.trim()
              ? <div className="md hp-report"><Markdown remarkPlugins={[remarkGfm]}>{h.step.output.trim()}</Markdown></div>
              : <p className="hp-lead">{stateOf(h.step) === "working" ? "It hasn't reported yet." : "It reported nothing."}</p>}
            {h.step.prompt && <details className="hp-more"><summary>What it was told</summary><pre>{h.step.prompt.trim()}</pre></details>}
            <details className="hp-more" open={stateOf(h.step) === "working"}>
              <summary>Its steps ({h.steps.length})</summary>
              {h.steps.length ? <div className="trail steps-trail">{h.steps.map((s) => <StepsCode key={s.id} step={s} fresh={false} />)}</div> : <p className="hp-lead">It took none{stateOf(h.step) === "working" ? " yet" : ""}.</p>}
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
  const map = useContext(HelperMapHost);
  const at = map.helpers.findIndex((x) => x.step.id === s.id), h: Helper = map.helpers[at] || { step: s, steps: [], model: "" };
  const state = stateOf(s), working = state === "working", failed = state === "failed";
  // Folded or open by hand wins over what the trail says; one at work is always open.
  const [hand, setHand] = useState<boolean | null>(null);
  const one = !working && (hand ?? compact);
  const [all, setAll] = useState(false);
  // (While its call is still arriving it has no name yet: "Helper" alone, not "Helper Helper 4".)
  const name = s.name || (working ? "" : nameOf(h, Math.max(0, at))), told = (s.prompt || "").trim();
  const now = h.steps.findLast((x) => x.status === "running" || x.status === "asking") || h.steps.at(-1);
  const line = working
    ? (now ? <><span className="hp-status-what">{now.status === "asking" ? "Waiting for your OK:" : "Working:"}</span> <span className={now.status === "running" ? "dots" : ""}>{now.label}</span></> : <span className="dots">Starting</span>)
    : <>{[words(s), facts(h)].filter(Boolean).join(" · ")}{failed && s.note && s.note !== "Stopped" ? <> · {s.note}</> : null}</>;
  const toggle = () => { if (!working) setHand(!one); };
  return (
    <div className={`trail-step steps-step hp-step k-agent ${s.status}${working ? " now" : ""}${failed ? " error" : ""}${one ? " one" : ""}${fresh ? " fresh" : ""}`}>
      <span className="trail-dot">{working ? <LoaderCircle className="spin" /> : s.status === "denied" ? <Ban /> : failed ? <TriangleAlert /> : <Bot />}</span>
      <div className="trail-body steps-body">
        <div className={`steps-line hp-head${working ? "" : " can"}${one ? "" : " open"}`} onClick={working ? undefined : toggle}>
          {working ? <span className="hp-kind">Helper</span>
            : <button type="button" className="hp-kind" aria-expanded={!one} title={one ? "Show this helper's card" : "Fold this helper into one line"} onClick={(e) => { e.stopPropagation(); toggle(); }}>Helper</button>}
          {name && <span className="hp-name" title={name}>{name}</span>}
          {s.agent && !one && <small className="steps-note-in">{s.agent}</small>}
          {one && <small className="steps-note-in hp-facts">{s.status === "done" ? facts(h) || line : line}</small>}
          <span className="steps-fill" />
          {!working && <ChevronRight className="steps-chev" aria-hidden="true" />}
        </div>
        {!one && <>
          {told && (
            <div className={`steps-card hp-told${all ? " all" : ""}`} role="button" tabIndex={0} aria-expanded={all} title={all ? "Show less of what it was told" : "Show everything it was told"}
              onClick={() => { if (!getSelection()?.toString()) setAll(!all); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAll(!all); } }}>
              <span className="hp-in" aria-label="What it was told">IN</span>
              <pre>{all ? told : told.replace(/\n\s*\n/g, "\n")}</pre>
            </div>
          )}
          <div className={`hp-status${failed ? " warn" : ""}`}>
            <i className={`hp-dot ${state}`} />
            <span className="hp-status-line" title={working && now ? now.label : undefined}>{line}</span>
            <button type="button" className="hp-open" title="Open this helper in the map of helpers: what it reported, what it was told and every step it took" onClick={() => map.open(s.id)}>Show transcript</button>
          </div>
        </>}
      </div>
    </div>
  );
}
