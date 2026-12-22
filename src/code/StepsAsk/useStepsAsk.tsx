// The step that asks a question right now: what's picked of it, and where the answers go (to the server, all at once
// after the last question).
import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { CodeApproval, CodeStep } from "../../../shared/code";
import { post } from "../../api";
import { AskDock, type View } from "./AskDock";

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
        count: chosen.length + (typed ? 1 : 0),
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
