// The commit message of the Source control tab: kept per folder as it's typed, its box as high as what's in it, and
// written by the chat's model on a click (a second click lets go of it).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { kept } from "../files";
import { gitDo } from "../git-types";

export function useCommitMessage(root: string, error: string, setError: (t: string) => void) {
  const { t } = useTranslation("codeTools");
  const [message, setMessage] = useState(() => kept.get(`code-commit-msg:${root}`, ""));
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setMessage(kept.get(`code-commit-msg:${root}`, ""));
  }, [root]);
  // The box is as high as what's written in it, up to a few lines.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(150, el.scrollHeight + 2)}px`;
  }, [message]);
  /** The message is being written by the chat's model (the button in the message box); a second click lets go of it. */
  const [writing, setWriting] = useState(false);
  const writingN = useRef(0);
  const writeIt = async () => {
    if (writing) {
      writingN.current++;
      setWriting(false);
      return;
    }
    const n = ++writingN.current;
    setWriting(true);
    setError("");
    try {
      const r = (await gitDo(root, "message", { model: localStorage.getItem("portal-model") || "" })) as unknown as {
        message: string;
      };
      if (writingN.current === n) {
        write(r.message);
        box.current?.focus();
      }
    } catch (e) {
      if (writingN.current === n) setError(t("git.message.writeError", { error: (e as Error).message }));
    }
    if (writingN.current === n) setWriting(false);
  };
  const write = (text: string) => {
    setMessage(text);
    kept.set(`code-commit-msg:${root}`, text);
    if (error) setError("");
  };
  return { message, write, box, writing, writeIt };
}
