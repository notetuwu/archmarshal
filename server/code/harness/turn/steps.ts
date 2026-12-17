// The steps of a turn: the one of a tool call (made the first time it's seen), and the step of one of Archmarshal's
// own tools that asks the person.
import type { CodeApproval, CodeStep } from "../../../../shared/code";
import { keyOf, waiting } from "../asking";
import { OURS } from "../common";
import { describe } from "../describe";
import type { Turn } from "./state";
import { show } from "./talk";

/** The step of a tool call: the one there is, or a new one at the end of the answer. */
export const stepOf = (t: Turn, id: string, tool: string, input: any, parent?: unknown): CodeStep => {
  let step = t.steps.get(id);
  if (!step) {
    step = {
      type: "code",
      id,
      tool,
      kind: "other",
      label: tool,
      status: "running",
      ...(typeof parent === "string" && parent ? { parent } : {}),
    };
    t.steps.set(id, step);
    t.began.set(id, Date.now());
    t.r.parts.push(step);
  }
  // (The call is first seen as it starts, with nothing in it yet: what it's called with comes after.)
  if (input && typeof input === "object" && Object.keys(input).length) t.inputs.set(id, input);
  else input = t.inputs.get(id);
  describe(
    step,
    t.r.folder,
    input,
    step.status === "running" ? 1 : step.status === "done" || step.status === "error" ? 2 : 0,
  );
  return step;
};

/** One of Archmarshal's own tools asks the person (own/tools.ts, through mcp.ts): the step of its call asks, with the
 *  question as its words, whatever the mode (Bypass too), and once (no "Always allow"). Null: no such step here. */
export const askOwn = async (t: Turn, name: string, useId: string, question: string): Promise<boolean | null> => {
  const { r, steps } = t;
  const tool = `${OURS}${name}`,
    step =
      (useId && steps.get(useId)?.tool === tool ? steps.get(useId) : undefined) ||
      [...steps.values()].reverse().find((s) => s.tool === tool && s.status === "running");
  if (!step || t.settled) return null;
  step.status = "asking";
  step.once = true;
  step.ask = question;
  describe(step, r.folder, t.inputs.get(step.id), 0);
  show(t, step);
  r.save();
  t.asked.add(step.id);
  const said = await new Promise<CodeApproval | null>((answer) => waiting.set(keyOf(r.chat.id, step.id), answer));
  waiting.delete(keyOf(r.chat.id, step.id));
  t.asked.delete(step.id);
  if (t.settled) return null;
  step.status = said?.allow ? "running" : "denied";
  delete step.ask;
  if (said?.allow) t.began.set(step.id, Date.now());
  describe(step, r.folder, t.inputs.get(step.id), step.status === "running" ? 1 : 0);
  show(t, step);
  r.save();
  return !!said?.allow;
};
