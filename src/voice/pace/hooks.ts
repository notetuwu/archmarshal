// The hooks that draw in step with the voice: an answer's parts as they show now (usePaced), and the island's line
// (useSaidLine). Both tick while a line is being said.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Part } from "../../../shared/types";
import { drawn } from "./draw";
import { progress, saidLength, WORD_BY_WORD, writtenAfter } from "./said";
import { paces, st, subscribe } from "./store";

/** An answer's parts as they're drawn now: paced while its reply is said (`key`: ChatView's for that answer), with a
 *  tick while a line is being said. */
export function usePaced(key: string, parts: Part[]): { parts: Part[]; paced: boolean } {
  // (Only this answer's own changes draw it again.)
  useSyncExternalStore(subscribe, () => paces.get(key)?.v ?? -1);
  const pace = paces.get(key);
  const [, tick] = useState(0);
  const speaking = !!pace?.line && WORD_BY_WORD;
  useEffect(() => {
    if (!speaking) return;
    const t = window.setInterval(() => tick((n) => n + 1), 90);
    return () => window.clearInterval(t);
  }, [speaking, pace]);
  return { parts: drawn(parts, pace), paced: !!pace && !pace.over };
}

/** The line the island shows while it speaks: the words said so far of the line being said, the whole of the last one
 *  said meanwhile; null when nothing is paced (no voice: the island shows its line as always). */
export function useSaidLine(): string | null {
  useSyncExternalStore(subscribe, () => st.version);
  const [, tick] = useState(0);
  const t = st.said?.t;
  useEffect(() => {
    if (!t || !WORD_BY_WORD) return;
    const i = window.setInterval(() => tick((n) => n + 1), 90);
    return () => window.clearInterval(i);
  }, [t]);
  const said = st.said;
  if (!said) return null;
  if (!said.t) return said.text;
  // (A word shows as the voice begins it.)
  const n = writtenAfter(said.text, progress(said.t) * saidLength(said.text)),
    sp = said.text.indexOf(" ", n + 1);
  return !WORD_BY_WORD || sp < 0 ? said.text : `${said.text.slice(0, sp)}…`;
}
