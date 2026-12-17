// What a move, a copy or files brought in say: the question when a name is taken, the toast with Undo (and its
// Undo), and what went wrong.
import { useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { friendly } from "../files";
import type { Tree } from "./useTree";
import type { Hands, Taken } from "./types";

export function useMoveNotes(hands: RefObject<Hands>, tree: Tree) {
  const { t } = useTranslation("code");
  const [ask, setAsk] = useState<{
    title: string;
    text: string;
    noReplace?: boolean;
    answer: (a: Taken | null) => void;
  } | null>(null);
  const [done, setDone] = useState<{ text: string; n: number; busy?: boolean; undo?: () => Promise<void> } | null>(
    null,
  );
  const doneN = useRef(0);
  const tell = (text: string, undo?: () => Promise<void>, busy = false) => {
    const n = ++doneN.current;
    setDone({ text, n, undo, busy });
    if (!busy) window.setTimeout(() => setDone((d) => (d?.n === n ? null : d)), 9000);
  };
  /** Something went wrong: said in the code view's note, and an earlier "Moved" goes (the two would lie on each other). */
  const fail = (text: string) => {
    setDone(null);
    hands.current.onError(text);
  };
  const asking = (title: string, text: string, noReplace = false) =>
    new Promise<Taken | null>((answer) => setAsk({ title, text, noReplace, answer }));
  const takeBack = async () => {
    const d = done;
    if (!d?.undo) return;
    setDone(null);
    try {
      await d.undo();
    } catch (e) {
      fail(t("fileTree.undo.error", { error: friendly(e) }));
      tree.refresh();
    }
  };
  return { ask, setAsk, done, setDone, tell, fail, asking, takeBack };
}

export type MoveNotes = ReturnType<typeof useMoveNotes>;
