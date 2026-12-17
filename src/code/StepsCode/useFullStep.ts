// A step's output and command in full: the chat comes with long ones cut (shared/step-cut.ts), so an opened step
// asks the server for the rest (GET /api/chats/<chat>/steps/<step>). The last few asked are kept for a quick reopen.
import { useContext, useEffect, useState } from "react";
import type { CodeStep } from "../../../shared/code";
import { api } from "../../api";
import { StepsHost } from "../StepsHost";

type Full = { output?: string; command?: string };
/** The steps asked lately, newest last (a few: an opened step's text can be large). */
const KEEP = 12;
const kept = new Map<string, Full>();

function remember(key: string, full: Full) {
  kept.delete(key);
  kept.set(key, full);
  while (kept.size > KEEP) kept.delete(kept.keys().next().value!);
}

/** The step's output and command, whole once they've come; `loading` while a cut one is being asked for. Without a
 *  chat to ask (or when asking fails) the cut texts stay. */
export function useFullStep(s: CodeStep): Full & { loading: boolean } {
  const { chatId } = useContext(StepsHost);
  const key = s.cut && chatId ? `${chatId}/${s.id}/${s.cut.output || 0}/${s.cut.command || 0}` : "";
  const [full, setFull] = useState<{ key: string; got: Full } | null>(() =>
    key && kept.has(key) ? { key, got: kept.get(key)! } : null,
  );
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (!key || kept.has(key)) return;
    let on = true;
    api<Full>(`/api/chats/${encodeURIComponent(chatId!)}/steps/${encodeURIComponent(s.id)}`).then(
      (got) => {
        remember(key, got);
        if (on) setFull({ key, got });
      },
      () => on && setFailed(key),
    );
    return () => {
      on = false;
    };
  }, [key, chatId, s.id]);
  if (!key) return { output: s.output, command: s.command, loading: false };
  const got = full?.key === key ? full.got : kept.get(key);
  if (got) return { output: got.output ?? s.output, command: got.command ?? s.command, loading: false };
  return { output: s.output, command: s.command, loading: failed !== key };
}
