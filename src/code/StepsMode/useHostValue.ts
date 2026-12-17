// What code mode's steps are told by the chat (StepsHost): the chat, its folder, how to open a file beside it (and
// the project told so), the message box's words, the pictures taken, and the mode set from a plan's approval.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CodeAllow } from "../../../shared/code";
import type { CodeSpaceProps } from "../CodeSpace";
import type { StepsHostValue } from "../StepsHost";
import { ALLOW, isCode, type Args } from "./mode-shared";

export function useHostValue({
  embed,
  activity,
  chatId,
  on,
  folder,
  take,
  messages,
  setAllowState,
}: Pick<Args, "embed" | "chatId" | "messages"> & {
  activity: CodeSpaceProps["activity"];
  on: boolean;
  folder: string | null;
  take: () => string;
  setAllowState: (a: CodeAllow) => void;
}) {
  const told = useRef(embed);
  told.current = embed;
  // A file's name clicked in a step: it opens beside the chat.
  const [open, setOpen] = useState<CodeSpaceProps["open"]>(null);
  const openFile = useCallback(
    (file: string, line?: number, diff?: boolean, root?: string) =>
      setOpen((o) => ({ n: (o?.n || 0) + 1, file, line, diff, ...(root ? { root } : {}) })),
    [],
  );
  useEffect(() => {
    told.current?.onActivity(activity);
  }, [activity]);
  useEffect(() => {
    if (open) told.current?.onOpen(open);
  }, [open]);
  // The pictures this chat's browser has taken, in the order they were taken (a click on one opens them all).
  const shots = useMemo(() => {
    const out: { name: string; of?: string }[] = [];
    for (const m of messages)
      for (const p of m.parts || []) if (isCode(p) && p.shot) out.push({ name: p.shot, of: p.label });
    return out;
  }, [messages]);
  const host = useMemo<StepsHostValue>(
    () => ({
      chatId,
      folder: on ? folder : null,
      open: on ? openFile : undefined,
      take,
      shots,
      onMode: (a) => {
        setAllowState(a);
        localStorage.setItem(ALLOW, a);
      },
    }),
    [chatId, on, folder, openFile, take, shots],
  );
  return { open, host };
}
