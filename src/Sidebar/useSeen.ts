// The left bar's dots: a chat that finished since it was last looked at has one, until it's opened.
import { useEffect, useRef, useState } from "react";
import type { ChatRun } from "../../shared/projects";
import { stored } from "./parts";

export function useSeen(shownChat: string, runs: Record<string, ChatRun>) {
  // A chat that finished since it was last looked at has a dot, until it's opened. (What finished before this
  // browser first saw the list doesn't count.)
  const [seen, setSeen] = useState<Record<string, number>>(() => stored("portal-seen", {}));
  const since = useRef<number>(
    stored("portal-seen-from", 0) || (localStorage.setItem("portal-seen-from", String(Date.now())), Date.now()),
  );
  const shownEnded = shownChat && runs[shownChat]?.state === "idle" ? runs[shownChat].since : 0;
  useEffect(() => {
    if (shownChat)
      setSeen((s) => {
        const next = { ...s, [shownChat]: Date.now() };
        localStorage.setItem("portal-seen", JSON.stringify(next));
        return next;
      });
  }, [shownChat, shownEnded]);
  const unread = (id: string, run?: ChatRun) =>
    id !== shownChat && !!run && run.state === "idle" && run.since > Math.max(seen[id] || 0, since.current);
  return unread;
}
