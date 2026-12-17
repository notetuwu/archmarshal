// Code mode switched on or off for a chat: whether it can be (Claude Code is here, the model can), the working folder,
// the mode (how much it may do without asking), and whether the chat has settled in its folder.
import { useCallback, useEffect, useState } from "react";
import { post } from "../../api";
import type { CodeAllow, CodeInfo, CodeState } from "../../../shared/code";
import { MODES, ALLOW, ON, ORDER, ORDER_NEW, codeInfo, knownInfo, type Args } from "./mode-shared";

export function useCodeSwitch({
  side,
  picked,
  chatId,
  embed,
  log,
  box,
  onOn,
}: Pick<Args, "side" | "picked" | "chatId" | "embed" | "log" | "box" | "onOn">) {
  const [info, setInfo] = useState<CodeInfo | null>(knownInfo);
  useEffect(() => {
    if (!side) codeInfo().then(setInfo, () => {});
  }, [side]);
  // A new chat starts with Code as it was left; a saved one has it when it worked in a folder (see adopt).
  const [want, setWant] = useState(() => !chatId && !side && localStorage.getItem(ON) === "on");
  // (A new chat starts without a folder: it's picked for it, the ones used lately being offered first. A project's chat
  // has the project's.)
  const [ownFolder, setFolderState] = useState<string | null>(null),
    folder = embed ? embed.folder : ownFolder;
  // (A project's new chat starts in the mode used last in that project, Keep going included.)
  const lastIn = embed?.id && !chatId ? localStorage.getItem(`${ALLOW}:${embed.id}`) : null,
    remembered = !!lastIn && (lastIn !== "loop" || !!embed?.loopable) && lastIn in MODES;
  const [allow, setAllowState] = useState<CodeAllow>(() => {
    if (remembered) return lastIn as CodeAllow;
    const a = embed?.allow || localStorage.getItem(ALLOW);
    return a === "ask" || a === "all" || a === "plan" ? a : "edits";
  });
  /** The chat has worked in its folder: it stays there. */
  const [ownLocked, setLocked] = useState(false),
    locked = embed ? true : ownLocked;
  // (Left on from last time, with a model picked since that can't do it: it's off until one that can is picked.)
  const available = !!info?.available && !side,
    can = !!picked?.code,
    on = embed ? !side : want && available && (can || locked);
  const setFolder = useCallback((f: string | null) => {
    setFolderState(f);
  }, []);
  // (Keep going is picked for one chat: the next new chat starts in the mode used before it.)
  // (A chat that exists keeps its mode on the server at once, not only with its next message: it opens in it again,
  // and a turn at work follows it where it can.)
  const setAllow = (a: CodeAllow) => {
    setAllowState(a);
    if (a !== "loop") localStorage.setItem(ALLOW, a);
    if (embed?.id) localStorage.setItem(`${ALLOW}:${embed.id}`, a);
    if (chatId && a !== "loop") post("/api/code/mode", { chatId, allow: a }).catch(() => {});
  };
  /** A new chat of a project may keep going; a chat that does stays in that mode (its loop decides what's asked). */
  const order = embed?.loopable && !chatId ? ORDER_NEW : ORDER,
    looping = allow === "loop" && !!chatId;
  /** A saved chat that worked in a folder opens with Code on, in that folder, with what it was allowed. */
  const adopt = useCallback((c?: CodeState) => {
    if (c) {
      setWant(true);
      setFolderState(c.folder);
      setAllowState(c.allow);
      setLocked(true);
    }
  }, []);
  // (A new chat of a project starts in the project's mode, once that's known.)
  const startIn = !chatId && !remembered ? embed?.allow : undefined;
  useEffect(() => {
    if (startIn) setAllowState(startIn);
  }, [startIn]);
  /** The chat moves into, or out of, the folder's place: the conversation stays where it was scrolled to, and the
   *  cursor goes back into the box. */
  const move = (to: boolean) => {
    const at = log.current?.scrollTop;
    setWant(to);
    setTimeout(() => {
      if (at != null && log.current) log.current.scrollTop = at;
      box.current?.focus();
    }, 0);
  };
  const toggle = () => {
    if (!on && !can) return;
    if (!on) onOn();
    localStorage.setItem(ON, on ? "off" : "on");
    move(!on);
  };
  return {
    info,
    folder,
    allow,
    setAllowState,
    locked,
    setLocked,
    available,
    can,
    on,
    setFolder,
    setAllow,
    order,
    looping,
    adopt,
    move,
    toggle,
  };
}
