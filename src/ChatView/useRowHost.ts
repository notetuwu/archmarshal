// What every message of the conversation is given that doesn't change while an answer is written: what Retry, Edit
// and "Continue in a new chat" do, and the host the cards of its tools talk to. Made once, reaching the chat's latest
// state through a ref, so the messages before the one being written aren't drawn again (MessageRow.tsx).
import { useMemo, useRef } from "react";
import type { RowActs } from "./MessageRow";
import type { Host } from "./types";
import type { ChatCtx } from "./useChat";

export function useRowHost(c: ChatCtx): { acts: RowActs; host: Host } {
  const now = useRef(c);
  now.current = c;
  const acts = useMemo<RowActs>(
    () => ({
      retry: (at) => now.current.retry(at),
      edit: (at) => now.current.setEditing(at),
      resend: (at, said) => now.current.resend(at, said),
      fork: (at) => void now.current.forkAt(at),
    }),
    [],
  );
  const chatId = c.id.current,
    model = c.model;
  const host = useMemo<Host>(
    () =>
      chatId
        ? {
            chatId,
            model,
            onOpenApp: (id, target) => now.current.onOpenApp(id, target),
            onAppChanged: (id) => now.current.onAppChanged(id),
            onFocus: (f) => now.current.pick(f),
            onSay: (t) => void now.current.send(t, []),
          }
        : null,
    [chatId, model],
  );
  return { acts, host };
}
