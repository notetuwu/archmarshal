// A step of code mode that waits for the person's OK: a command or a change to a file (a card that names the tool and
// what it will do, shows it, and offers Deny, Always allow and Allow), or a plan to approve before anything changes.
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Map as MapIcon, ShieldQuestion } from "lucide-react";
import type { CodeAllow, CodeApproval, CodeStep } from "../../shared/code";
import { post } from "../api";
import { StepsHost } from "./StepsHost";

/** Sends the person's answer to a step. Once sent, `waiting` until the step's next news (the step arrives anew when
 *  the server heard the answer); if the answer didn't get through, `note` says so and it can be given again. */
function useAnswer(step: CodeStep) {
  const { chatId } = useContext(StepsHost);
  const [sent, setSent] = useState<CodeStep | null>(null);
  const [note, setNote] = useState("");
  const waiting = sent === step;
  async function tell(said: Omit<CodeApproval, "chatId" | "stepId">) {
    if (waiting) return false;
    if (!chatId) { setNote("This chat isn't saved yet, so there's nothing to answer. Send the message again."); return false; }
    setSent(step); setNote("");
    try {
      const r = await post<{ ok: boolean }>("/api/code/approve", { chatId, stepId: step.id, ...said } satisfies CodeApproval);
      if (r.ok) return true;
      setSent(null); setNote("Nothing is waiting for this answer any more (the answer was stopped, or the app restarted). Send your message again.");
    } catch (e) { setSent(null); setNote(`Your answer didn't get through (${(e as Error).message}). Try again.`); }
    return false;
  }
  return { waiting, note, tell };
}
/** Ready for Enter, unless they're in the middle of writing something. */
function useFocusFirst(btn: React.RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    const at = document.activeElement;
    if (!at || at === document.body || (at instanceof HTMLTextAreaElement && !at.value)) btn.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** `children`: what it wants to do (the command, the change). With the card focused, Enter allows and Esc denies.
 *  What's written in the message box goes along with a Deny, as what to do instead. */
export function Approval({ step, children }: { step: CodeStep; children?: ReactNode }) {
  const host = useContext(StepsHost);
  const { waiting, note, tell } = useAnswer(step);
  const allowBtn = useRef<HTMLButtonElement>(null);
  useFocusFirst(allowBtn);
  const deny = () => { const say = host.take?.() || ""; tell({ allow: false, ...(say ? { say } : {}) }); };
  return (
    <div className="steps-approve" onKeyDown={(e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); deny(); }
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement && e.target !== allowBtn.current)) { e.preventDefault(); tell({ allow: true }); }
    }}>
      <div className="steps-approve-head"><ShieldQuestion /> <b>{step.tool.startsWith("mcp__archmarshal__") ? "Archmarshal" : step.tool || "Tool"}</b> <span>{step.label}</span></div>
      {step.ask && <p className="steps-own">{step.ask}</p>}
      {children}
      {step.note && <div className="steps-why">{step.note}</div>}
      {note && <div className="steps-note">{note}</div>}
      <div className="steps-approve-foot">
        {waiting && <span className="muted dots">Telling it</span>}
        <button type="button" className="steps-btn quiet" disabled={waiting} title="Don't do this (Esc). If you wrote something in the message box, it's told that as what to do instead." onClick={deny}>Deny <kbd>Esc</kbd></button>
        {!step.once && <button type="button" className="steps-btn" disabled={waiting} title="Don't ask again for this kind of thing in this chat" onClick={() => tell({ allow: true, always: true })}>Always allow</button>}
        <button type="button" ref={allowBtn} className="steps-btn primary" disabled={waiting} title="Let it do this, once (Enter)" onClick={() => tell({ allow: true })}>Allow <kbd>↵</kbd></button>
      </div>
    </div>
  );
}

const MD = { a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" /> };
/** A plan as it reads: Markdown, like an answer's text. */
export function PlanText({ text }: { text: string }) {
  return <div className="md steps-plan-text"><Markdown remarkPlugins={[remarkGfm]} components={MD}>{text}</Markdown></div>;
}

/** Plan mode: the plan it wants to carry out, to approve before anything changes. Yes starts it, in the mode picked
 *  (the mode button follows); Keep planning sends it back, with what's written in the message box as what to change. */
export function ApprovalPlan({ step }: { step: CodeStep }) {
  const host = useContext(StepsHost);
  const { waiting, note, tell } = useAnswer(step);
  const first = useRef<HTMLButtonElement>(null);
  useFocusFirst(first);
  const yes = async (then: CodeAllow) => { if (await tell({ allow: true, then })) host.onMode?.(then); };
  const back = () => { const say = host.take?.() || ""; tell({ allow: false, ...(say ? { say } : {}) }); };
  return (
    <div className="steps-approve steps-plan" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); back(); } }}>
      <div className="steps-approve-head"><MapIcon /> <b>Plan</b> <span>Nothing has been changed yet. Go ahead with this?</span></div>
      <div className="steps-plan-body"><PlanText text={step.plan || step.label} /></div>
      {note && <div className="steps-note">{note}</div>}
      <div className="steps-approve-foot">
        {waiting && <span className="muted dots">Telling it</span>}
        <button type="button" className="steps-btn quiet" disabled={waiting} title="Not yet: it goes on planning (Esc). Write what should be different in the message box first, and it's told that." onClick={back}>Keep planning <kbd>Esc</kbd></button>
        <button type="button" className="steps-btn" disabled={waiting} title="Carry out the plan, asking before every change to a file and every command" onClick={() => yes("ask")}>Yes, ask before edits</button>
        <button type="button" ref={first} className="steps-btn primary" disabled={waiting} title="Carry out the plan in auto mode: only what's risky waits for your OK" onClick={() => yes("edits")}>Yes, in auto mode</button>
      </div>
    </div>
  );
}
