// The answer being written in code mode: its steps, what it's doing to a file right now (for follow mode), its to-do
// list, what it asks (a question, a plan to approve), what it's doing in a few words and how fast it writes.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { post } from "../../api";
import type { CodeSpaceProps } from "../CodeSpace";
import { useStepsAsk } from "../StepsAsk";
import { isCode, type Args } from "./mode-shared";

export function useLiveSteps({
  messages,
  busy,
  chatId,
  text,
  setText,
  box,
}: Pick<Args, "messages" | "busy" | "chatId" | "text" | "setText" | "box">) {
  const { t } = useTranslation("code");
  const last = messages[messages.length - 1],
    live = busy && last?.role === "assistant" && !!last.live ? last : null;
  const steps = useMemo(() => (live?.parts || []).filter(isCode), [live?.parts]);
  const act = useRef<{ key: string; n: number; made: CodeSpaceProps["activity"] }>({ key: "", n: 0, made: null });
  const activity = useMemo(() => {
    const s = [...steps].reverse().find((x) => x.file);
    if (!s?.file) return null;
    const key = `${s.id}|${s.file}|${s.line || 0}`,
      isLive = s.status === "running" || s.status === "asking",
      was = act.current;
    if (key === was.key && was.made && was.made.live === isLive) return was.made;
    const n = key === was.key ? was.n : was.n + 1;
    act.current = {
      key,
      n,
      made: {
        n,
        file: s.file,
        line: s.line,
        kind: s.kind,
        live: isLive,
        ...((s as { root?: string }).root ? { root: (s as { root?: string }).root } : {}),
      },
    };
    return act.current.made;
  }, [steps]);
  const todos = useMemo(() => [...steps].reverse().find((s) => s.todos?.length)?.todos || null, [steps]);
  const waitsOk = steps.some((s) => s.status === "asking" && s.kind !== "question");
  const question = steps.find((s) => s.status === "asking" && s.kind === "question" && s.questions?.length) || null;
  const ask = useStepsAsk({ step: question, chatId, text, setText, box });
  // A plan that waits to be approved: what's sent from the message box meanwhile is "keep planning", with those words.
  const plan = steps.find((s) => s.status === "asking" && s.kind === "plan") || null;
  const textNow = useRef(text);
  textNow.current = text;
  const take = useCallback(() => {
    const said = textNow.current.trim();
    if (said) setText("");
    return said;
  }, [setText]);
  const submit = () => {
    if (ask.submit()) return true;
    if (!plan) return false;
    const say = take();
    if (say && chatId)
      post("/api/code/approve", { chatId, stepId: plan.id, allow: false, say }).catch(() => setText(say));
    return true;
  };
  // What it's doing right now, in a few words.
  const running = [...steps].reverse().find((s) => s.status === "running"),
    lastPart = live?.parts?.[live.parts.length - 1];
  /** How fast the model writes right now, and what its server says it is at (the harness says, once a second);
   *  forgotten when the answer is through. */
  const [tokS, setTokS] = useState(0),
    [serverSays, setServerSays] = useState(""),
    [slow, setSlow] = useState("");
  useEffect(() => {
    if (!busy) {
      setTokS(0);
      setServerSays("");
      setSlow("");
    }
  }, [busy]);
  const doing = running
    ? running.label
    : serverSays || (lastPart?.type === "text" ? t("stepsMode.doing.writing") : t("stepsMode.doing.thinking"));
  /** The harness said how fast it writes. */
  const rate = (n: number, says?: string, slowly?: string) => {
    setTokS(n);
    setServerSays(says || "");
    setSlow(slowly || "");
  };
  return { live, activity, todos, waitsOk, question, ask, plan, take, submit, doing, tokS, slow, rate };
}
