// What a chat's helpers are: each with its own steps, found in the conversation; and the map they share (a context).
import { createContext, useMemo, useState } from "react";
import type { CodeStep } from "../../../shared/code";
import type { ChatMessage } from "../../../shared/types";

export interface Helper {
  step: CodeStep;
  steps: CodeStep[];
  /** The model of the answer it was started in. */ model: string;
}

export const isHelper = (s: CodeStep) => s.kind === "agent" && (s.tool === "Task" || s.tool === "Agent");
/** A helper shown as its card in the answer: any but one that waits for the person's OK (that stays the usual step). */
export const helperCard = (s: CodeStep) => isHelper(s) && s.status !== "asking";

/** The chat's helpers and its map, for the cards in the answers and the pill: `at` is what the map shows (null: it's
 *  shut, "": all the helpers, an id: that helper). */
export interface HelperMapValue {
  helpers: Helper[];
  at: string | null;
  open: (at: string | null) => void;
  here?: boolean;
}
export const HelperMapHost = createContext<HelperMapValue>({ helpers: [], at: null, open: () => {} });
export function useHelperMap(helpers: Helper[]): HelperMapValue {
  const [at, open] = useState<string | null>(null);
  return useMemo(() => ({ helpers, at, open, here: true }), [helpers, at]);
}
/** A step a helper took: shown with its helper, not in the answer's own list (unless it waits for the person). */
export const ofHelper = (s: CodeStep) => !!s.parent && s.status !== "asking";

/** The helpers of a conversation, in the order they were started, each with its own steps. */
export function helpersOf(messages: Pick<ChatMessage, "role" | "parts" | "model">[]): Helper[] {
  const out: Helper[] = [],
    by = new Map<string, Helper>();
  for (const m of messages)
    for (const p of m.parts || []) {
      if (p.type !== "code") continue;
      if (isHelper(p)) {
        const h = { step: p, steps: [], model: m.model || "" };
        by.set(p.id, h);
        out.push(h);
      } else if (p.parent) by.get(p.parent)?.steps.push(p);
    }
  return out;
}
