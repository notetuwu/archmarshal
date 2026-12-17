// The harness's hooks, asked before and after each tool call: for a model on this computer the watch for going
// round in circles (code/circles), and in plan mode what a command may do (code/policy, judgeLook).
import os from "node:os";
import { judgeLook } from "../../policy";
import { commandNamesHidden, hidden } from "../../scope";
import { isShell } from "../common";
import type { Turn } from "./state";
import { control, write } from "./talk";

/** Plan mode: whether a command may run. What names a file kept from the model is refused as it is in every mode. */
const planLook = (t: Turn, tool: string, input: any): { deny?: string } => {
  const { r, scope } = t;
  if (commandNamesHidden(scope, input?.command))
    return {
      deny: "This command names a file that's kept from you by the user's settings for this project. Don't try to get at it another way: work without it, and say so if something can't be done without it.",
    };
  const no = judgeLook(tool, input, {
    cwd: r.folder,
    roots: scope.roots,
    hidden: (f) => hidden(scope, f),
    temp: os.tmpdir(),
  });
  return no ? { deny: no } : {};
};
/** The harness's hooks, asked before and after each tool call (set up in once.ts for a model on this computer, and for
 *  any model in plan mode): a call that goes round in circles is refused, or followed by a word to the model; past
 *  the last word, the turn ends. In plan mode a command is allowed or refused by what it does (planLook). */
export const hook = (t: Turn, ev: any) => {
  const { r, watch, nudged } = t;
  const i = ev.request?.input || {},
    event = String(i.hook_event_name || ""),
    tool = String(i.tool_name || ""),
    id = String(i.tool_use_id || ev.request?.tool_use_id || "");
  // (A helper's calls are watched apart from the main conversation's.)
  const who = String(i.agent_id || "");
  const told =
    !watch || t.settled
      ? null
      : event === "PreToolUse"
        ? watch.before(tool, i.tool_input, who)
        : event === "PostToolUse" || event === "PostToolUseFailure"
          ? watch.after(tool, i.tool_input, event === "PostToolUseFailure", who)
          : null;
  // Plan mode (still: an approved plan ends it): a command that only reads runs; another is refused, with why.
  const look =
    r.allow === "plan" && event === "PreToolUse" && isShell(tool) && !t.settled
      ? planLook(t, tool, i.tool_input)
      : null;
  const decide = (decision: "allow" | "deny", reason: string) => ({
    hookSpecificOutput: { hookEventName: event, permissionDecision: decision, permissionDecisionReason: reason },
  });
  const answer =
    event === "PreToolUse" && told?.deny
      ? decide("deny", told.say)
      : look
        ? decide(look.deny ? "deny" : "allow", look.deny || "Plan mode: it only reads.")
        : !told
          ? {}
          : event === "PreToolUse"
            ? {}
            : { hookSpecificOutput: { hookEventName: event, additionalContext: told.say } };
  write(t, {
    type: "control_response",
    response: { subtype: "success", request_id: ev.request_id, response: answer },
  });
  if (!told) return;
  if (id) nudged.set(id, told);
  if (told.stop && !t.circled) {
    t.circled =
      "It kept going round in circles after being told to answer with what it had, so its turn was stopped. What it did is above; send a message to go on, or say more precisely what you need.";
    void control(t, { subtype: "interrupt" });
  }
};
