// The helpers of a chat in code mode (the harness's Task tool), as Claude Code shows its agents: a pill in the message
// box that says how many there are, and a map that opens from it. The chat is at the left, each helper at the right
// with how long it took and how many tokens it used; a click on a helper shows what it reported, what it was told and
// the steps it took.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowLeft, X } from "lucide-react";
import type { CodeStep } from "../../shared/code";
import type { ChatMessage, ContextUse } from "../../shared/types";
import { tokensShort } from "../ContextRing";
import { StepsCode } from "./StepsCode";

export interface Helper { step: CodeStep; steps: CodeStep[]; /** The model of the answer it was started in. */ model: string }

const isHelper = (s: CodeStep) => s.kind === "agent" && (s.tool === "Task" || s.tool === "Agent");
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
  const [open, setOpen] = useState(false);
  if (!p.helpers.length) return null;
  const working = p.helpers.filter((h) => stateOf(h.step) === "working").length, n = p.helpers.length;
  return (
    <>
      <button type="button" className={`cp-tool cp-helpers${working ? " on" : ""}`} aria-haspopup="dialog" onClick={() => setOpen(true)}
        title={`${n} helper${n === 1 ? "" : "s"} in this chat${working ? `, ${working} at work right now` : ""}. Click to see them: what each was told, what it did and what it reported.`}>
        <i className={working ? "work" : ""} /><span>{working ? `${working} of ${n} helper${n === 1 ? "" : "s"} working` : `${n} helper${n === 1 ? "" : "s"}`}</span>
      </button>
      {open && <HelperMap {...p} onClose={() => setOpen(false)} />}
    </>
  );
}

function HelperMap({ helpers, title, modelName, model, context, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<string | null>(null);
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
