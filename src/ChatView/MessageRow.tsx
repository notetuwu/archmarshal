// One message of the conversation, drawn again only when what it shows changes: while an answer is written, the
// messages before it keep their objects and props, so they're skipped (a long chat has thousands of elements).
import { memo, useMemo } from "react";
import type { AppInfo } from "../../shared/types";
import { roundTitle } from "../loop/loop";
import { RoundMark } from "../loop/LoopParts";
import { Answer } from "./Answer";
import { Asked } from "./Asked";
import type { Arts, Host, Shown } from "./types";

/** What a message can do, the same functions for the chat's whole life (they reach the chat's latest state). */
export interface RowActs {
  retry: (at: number) => void;
  edit: (at: number | null) => void;
  resend: (at: number, said: string) => void;
  fork: (at: number) => void;
}

/** Each a plain value, so a message whose own ones didn't change isn't drawn again. */
interface RowProps {
  m: Shown;
  at: number;
  acts: RowActs;
  retry: boolean;
  edit: boolean;
  editing: boolean;
  coding: boolean;
  fork: boolean;
  forking: boolean;
  apps: AppInfo[];
  arts: Arts;
  host: Host;
  quiet: boolean;
  readKey: string;
  onGrow: () => void;
}

export const MessageRow = memo(function MessageRow(p: RowProps) {
  const { m, at, acts } = p;
  const edit = useMemo(
    () =>
      p.edit
        ? {
            on: p.editing,
            coding: p.coding,
            start: () => acts.edit(at),
            cancel: () => acts.edit(null),
            send: (said: string) => acts.resend(at, said),
          }
        : undefined,
    [p.edit, p.editing, p.coding, acts, at],
  );
  const fork = useMemo(
    () => (p.fork ? { busy: p.forking, go: () => acts.fork(at) } : undefined),
    [p.fork, p.forking, acts, at],
  );
  if (m.role === "user") {
    if (roundTitle(m.from)) return <RoundMark m={m} />;
    return <Asked m={m} retry={p.retry ? () => acts.retry(at) : undefined} edit={edit} />;
  }
  return (
    <Answer
      at={at}
      m={m}
      apps={p.apps}
      arts={p.arts}
      quiet={p.quiet}
      host={p.host}
      fork={fork}
      readKey={`${p.readKey}:${at}`}
      onGrow={p.onGrow}
    />
  );
});
