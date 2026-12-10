// A step of code mode that waits for the person's OK (a command, a change to a file): Allow, Always allow, Deny.
import { useContext, useEffect, useRef, useState } from "react";
import { Check, CheckCheck, X } from "lucide-react";
import type { CodeApproval, CodeStep } from "../../shared/code";
import { post } from "../api";
import { StepsHost } from "./StepsHost";

/** The buttons under what the step wants to do. Once one is pressed they wait for the step's next news (the step
 *  arrives anew when the server heard the answer); if the answer didn't get through, they can be pressed again. */
export function Approval({ step }: { step: CodeStep }) {
  const { chatId } = useContext(StepsHost);
  const [sent, setSent] = useState<CodeStep | null>(null);
  const [note, setNote] = useState("");
  const waiting = sent === step;
  const allowBtn = useRef<HTMLButtonElement>(null);
  // Ready for Enter, unless they're in the middle of writing something.
  useEffect(() => {
    const at = document.activeElement;
    if (!at || at === document.body || (at instanceof HTMLTextAreaElement && !at.value)) allowBtn.current?.focus({ preventScroll: true });
  }, []);
  async function answer(allow: boolean, always?: boolean) {
    if (waiting) return;
    if (!chatId) return setNote("This chat isn't saved yet, so there's nothing to answer. Send the message again.");
    setSent(step); setNote("");
    try {
      const said: CodeApproval = { chatId, stepId: step.id, allow, ...(always ? { always } : {}) };
      const r = await post<{ ok: boolean }>("/api/code/approve", said);
      if (!r.ok) { setSent(null); setNote("Nothing is waiting for this answer any more (the answer was stopped, or the app restarted). Send your message again."); }
    } catch (e) { setSent(null); setNote(`Your answer didn't get through (${(e as Error).message}). Try again.`); }
  }
  return (
    <div className="steps-ask" onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); answer(true); } }}>
      <div className="steps-ask-btns">
        <button type="button" ref={allowBtn} className="btn small primary" disabled={waiting} title="Let it do this, once (Enter)" onClick={() => answer(true)}><Check /> Allow</button>
        <button type="button" className="btn small" disabled={waiting} title="Don't ask again for this kind of thing in this chat" onClick={() => answer(true, true)}><CheckCheck /> Always allow</button>
        <button type="button" className="btn small" disabled={waiting} title="Don't do this; it's told so and goes on another way" onClick={() => answer(false)}><X /> Deny</button>
        {waiting && <span className="muted dots">Telling it</span>}
      </div>
      {note && <div className="steps-note">{note}</div>}
    </div>
  );
}
