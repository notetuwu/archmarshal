// What the person chose when starting a loop last (kept in the browser), who gives the final verdict, and the page's
// own switch for showing a quiet chat's every word.
import { useSyncExternalStore } from "react";
import { LOOP_DEFAULTS } from "../../shared/loop";
import type { ModelList } from "../../shared/types";

// ---- Starting one: what was chosen last ----
export interface LoopOpts {
  /** 0: not picked ("Auto"): the server decides by the size of the task. */ maxRounds: number;
  maxMinutes: number;
  /** Who gives the final verdict: "" the model that builds, "auto" a Claude model when there is one, else a model's id. */ judge: string;
  quiet: boolean;
}
const OPTS = "portal-loop-opts";
export function loopOpts(): LoopOpts {
  let kept: Partial<LoopOpts> = {};
  try {
    kept = JSON.parse(localStorage.getItem(OPTS) || "{}") || {};
  } catch {
    /* as if nothing was kept */
  }
  return {
    maxRounds: Number(kept.maxRounds) || 0,
    maxMinutes: Number(kept.maxMinutes) || LOOP_DEFAULTS.maxMinutes,
    judge: typeof kept.judge === "string" ? kept.judge : "auto",
    quiet: typeof kept.quiet === "boolean" ? kept.quiet : LOOP_DEFAULTS.quiet,
  };
}
export const keepLoopOpts = (o: LoopOpts) => {
  try {
    localStorage.setItem(OPTS, JSON.stringify(o));
  } catch {
    /* storage blocked */
  }
};
/** The model that gives the final verdict, for what was chosen ("": the model that builds). "auto" is a Claude model
 *  of the person's plan when there is one and something else builds. */
export function judgeOf(o: LoopOpts, models: ModelList, builder: string): string {
  const has = (id: string) => models.models.some((m) => m.id === id);
  if (o.judge && o.judge !== "auto") return has(o.judge) && o.judge !== builder ? o.judge : "";
  if (!o.judge || builder.startsWith("claude-code::")) return "";
  return (
    ["claude-code::sonnet", "claude-code::default"].find(has) ||
    models.models.find((m) => m.providerId === "claude-code")?.id ||
    ""
  );
}

// ---- Quiet: showing everything all the same (the page's own, by chat) ----
const LOUD = "portal-quiet-all";
let loud: Record<string, 1> = (() => {
  try {
    return JSON.parse(localStorage.getItem(LOUD) || "{}") || {};
  } catch {
    return {};
  }
})();
const loudSubs = new Set<() => void>();
const loudSub = (f: () => void) => {
  loudSubs.add(f);
  return () => {
    loudSubs.delete(f);
  };
};
/** Whether a quiet chat shows everything it says anyway, and the switch for it. */
export function useLoud(chatId?: string | null): [boolean, () => void] {
  const now = useSyncExternalStore(loudSub, () => loud),
    id = chatId || "";
  return [
    !!now[id],
    () => {
      if (!id) return;
      const { [id]: was, ...rest } = loud;
      loud = was ? rest : { ...rest, [id]: 1 };
      try {
        localStorage.setItem(LOUD, JSON.stringify(loud));
      } catch {
        /* storage blocked */
      }
      for (const f of loudSubs) f();
    },
  ];
}
