// The harness asks whether a tool may run, or the model asks the person something (AskUserQuestion), or proposes
// its plan (ExitPlanMode): decided here by the mode and the rules, or asked of the person in the step.
import os from "node:os";
import type { CodeAllow, CodeApproval } from "../../../../shared/code";
import { autoCheck } from "../../autocheck";
import { judge } from "../../policy";
import { commandNamesHidden, hidden, namesHidden } from "../../scope";
import { allowed, covered, keyOf, ruleOf, waiting } from "../asking";
import { isShell, OURS, short } from "../common";
import { describe } from "../describe";
import type { Turn } from "./state";
import { stepOf } from "./steps";
import { show, write } from "./talk";

/** The harness asks whether a tool may run, or the model asks the person something. */
export const ask = async (t: Turn, ev: any) => {
  const { r, scope, first, began } = t;
  const q = ev.request,
    id = String(q.tool_use_id || `ask-${ev.request_id}`),
    tool = String(q.tool_name || "");
  const reply = (response: object) =>
    write(t, { type: "control_response", response: { subtype: "success", request_id: ev.request_id, response } });
  const step = stepOf(t, id, tool, q.input);
  const question = tool === "AskUserQuestion",
    plan = tool === "ExitPlanMode";
  // (The project's own chats are the person's own app, and every call shows as a step: never asked.)
  if (tool.startsWith(OURS)) {
    show(t, stepOf(t, id, tool, q.input));
    return reply({ behavior: "allow", updatedInput: q.input || {} });
  }
  // A file that's kept from the model (the project's settings): refused, whatever is allowed otherwise.
  if (!question && !plan && namesHidden(scope, q.input)) {
    step.status = "denied";
    step.note = "Private file";
    show(t, step);
    r.save();
    return reply({
      behavior: "deny",
      message:
        "This file is kept from you by the user's settings for this project. Don't try to get at it another way: work without it, and say so if something can't be done without it.",
    });
  }
  // (A command that names such a file is always asked, even where commands like it were allowed for good.)
  const names = !question && !plan && isShell(tool) && commandNamesHidden(scope, q.input?.command);
  if (!question && !plan && !names && (r.allow === "all" || covered(r.chat.id, q))) {
    show(t, step);
    return reply({ behavior: "allow", updatedInput: q.input || {} });
  }
  // Keep going: the usual work in its own copy goes ahead; what reaches further is asked, with why (code/policy).
  // Auto with a Claude model: Claude Code's own auto mode judged it already, and what it asks reaches the person.
  // Auto with another model: the same reading, looser, as the person is there (the harness's own "accept edits"
  // would ask for nearly every command); what it would ask is then judged by the model, by auto mode's rules.
  const verdict =
    (r.allow === "loop" || (r.allow === "edits" && !first)) && !question && !plan && !names
      ? judge(tool, q.input, {
          cwd: r.folder,
          roots: scope.roots,
          hidden: (f) => hidden(scope, f),
          temp: os.tmpdir(),
          trusted: (allowed.get(r.chat.id) || []).flatMap((a) => (a.program ? [a.program] : [])),
          ...(r.allow === "edits" ? { attended: true, writable: [r.folder, ...scope.extras.map((e) => e.path)] } : {}),
        })
      : null;
  if (verdict && "allow" in verdict) {
    show(t, step);
    return reply({ behavior: "allow", updatedInput: q.input || {} });
  }
  let blocked = "";
  if (verdict && r.allow === "edits") {
    step.note = "Auto mode's safety check is looking at it";
    show(t, step);
    const check = await autoCheck({
      provider: r.found.provider,
      model: r.found.model,
      signal: r.signal,
      request: r.text,
      folder: r.folder,
      why: verdict.ask,
      tool,
      input: q.input,
    });
    if (t.settled) return;
    delete step.note;
    if (check?.allow) {
      show(t, step);
      return reply({ behavior: "allow", updatedInput: q.input || {} });
    }
    if (check) blocked = check.reason;
  }
  step.status = "asking";
  describe(step, r.folder, q.input, 0);
  if (names) step.note = "It names a file that's kept from the model (the project's settings)";
  else if (blocked) step.note = short(`Auto mode's check: ${blocked}`, 240);
  else if (verdict) step.note = short(verdict.ask, 240);
  else if (!question && !plan && typeof q.decision_reason === "string" && q.decision_reason)
    step.note = short(q.decision_reason, 200);
  else delete step.note;
  show(t, step);
  r.save();
  t.asked.add(id);
  const said = await new Promise<CodeApproval | null>((answer) => waiting.set(keyOf(r.chat.id, id), answer));
  waiting.delete(keyOf(r.chat.id, id));
  t.asked.delete(id);
  if (t.settled) return;
  if (!said) {
    if (t.interrupted && step.status === "asking") {
      step.status = "error";
      step.note = "Stopped";
      show(t, step);
      r.save();
    }
    return;
  }
  delete step.note;
  if (question) {
    if (said.allow && said.answers && Object.keys(said.answers).length) {
      step.answers = said.answers;
      step.status = "done";
      describe(step, r.folder, q.input, 2);
      reply({ behavior: "allow", updatedInput: { ...(q.input || {}), answers: said.answers } });
    } else {
      step.status = "denied";
      reply({
        behavior: "deny",
        message:
          "The person chose not to answer this question. Go on with your best judgement, or say what you need to know.",
      });
    }
  } else if (plan) {
    if (said.allow) {
      // Approved: the harness leaves plan mode for the mode the person picked (said in the same answer, as its own
      // "allow and switch to…" does), and the chat keeps that mode.
      const next: CodeAllow = said.then === "edits" ? "edits" : "ask";
      step.status = "done";
      reply({
        behavior: "allow",
        updatedInput: q.input || {},
        updatedPermissions: [
          {
            type: "setMode",
            mode: next === "edits" ? (first ? "auto" : "acceptEdits") : "default",
            destination: "session",
          },
        ],
      });
      r.allow = next;
      if (r.chat.code) r.chat.code.allow = next;
    } else {
      step.status = "denied";
      reply({
        behavior: "deny",
        message: said.say
          ? `The user wants changes to the plan: ${said.say}\nStay in plan mode: change the plan accordingly and propose it again.`
          : "The user didn't approve this plan. Stay in plan mode and keep planning: ask them what they'd like changed if that isn't clear.",
      });
    }
    describe(step, r.folder, q.input, 0);
  } else if (said.allow) {
    if (said.always && !names)
      allowed.set(
        r.chat.id,
        [
          ...(allowed.get(r.chat.id) || []),
          verdict && "program" in verdict && verdict.program ? { tool, program: verdict.program } : ruleOf(q),
        ].slice(-200),
      );
    step.status = "running";
    began.set(id, Date.now());
    describe(step, r.folder, q.input, 1);
    reply({ behavior: "allow", updatedInput: q.input || {} });
  } else {
    step.status = "denied";
    reply({
      behavior: "deny",
      message: `The person said no to this${said.say ? `, and wrote: ${said.say}\n` : ". "}Don't try to get it done another way: go on without it, or ask them what they'd like instead.`,
    });
  }
  show(t, step);
  r.save();
};
