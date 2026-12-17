// Answering a step of code mode that waits for the person's OK (Approval.tsx): sending the answer, and the button
// that has the keyboard first.
import { useContext, useEffect, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { CodeApproval, CodeStep } from "../../shared/code";
import { post } from "../api";
import { StepsHost } from "./StepsHost";

/** Sends the person's answer to a step. Once sent, `waiting` until the step's next news (the step arrives anew when
 *  the server heard the answer); if the answer didn't get through, `note` says so and it can be given again. */
export function useAnswer(step: CodeStep) {
  const { t } = useTranslation("code");
  const { chatId } = useContext(StepsHost);
  const [sent, setSent] = useState<CodeStep | null>(null);
  const [note, setNote] = useState("");
  const waiting = sent === step;
  async function tell(said: Omit<CodeApproval, "chatId" | "stepId">) {
    if (waiting) return false;
    if (!chatId) {
      setNote(t("approval.unsaved"));
      return false;
    }
    setSent(step);
    setNote("");
    try {
      const r = await post<{ ok: boolean }>("/api/code/approve", {
        chatId,
        stepId: step.id,
        ...said,
      } satisfies CodeApproval);
      if (r.ok) return true;
      setSent(null);
      setNote(t("approval.expired"));
    } catch (e) {
      setSent(null);
      setNote(t("approval.error", { error: (e as Error).message }));
    }
    return false;
  }
  return { waiting, note, tell };
}
/** Ready for Enter, unless they're in the middle of writing something. */
export function useFocusFirst(btn: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    const at = document.activeElement;
    if (!at || at === document.body || (at instanceof HTMLTextAreaElement && !at.value))
      btn.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
