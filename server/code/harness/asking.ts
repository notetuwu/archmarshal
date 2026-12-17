// Asking the person: the steps that wait for their answer, the turns at work that a mode change or one of
// Archmarshal's own tools reaches, and the "don't ask again" rules of each chat.
import type { CodeAllow, CodeApproval } from "../../../shared/code";
import { answerOk } from "../../own/ask";
import { readChat, writeChat } from "../../store";
import { isShell } from "./common";

/** The steps that are asking, by chat and step: how the person's answer reaches the run that waits for it. */
export const waiting = new Map<string, (a: CodeApproval | null) => void>();
export const keyOf = (chatId: string, stepId: string) => `${chatId}\n${stepId}`;

/** The turns at work, by chat: how one of Archmarshal's own tools has the person asked in a step (askStep). */
export const askers = new Map<string, (name: string, useId: string, question: string) => Promise<boolean | null>>();
/** Asks the person, in the step of that call of one of Archmarshal's own tools (code/mcp.ts), and waits: true only for
 *  their yes. Throws when the chat has no turn at work that made such a call. */
export async function askStep(chatId: string, name: string, useId: string, question: string): Promise<boolean> {
  const ask = askers.get(chatId);
  const said = ask ? await ask(name, useId, question) : null;
  if (said === null)
    throw new Error("The user can't be asked right now (this chat's turn isn't at work), so nothing was done.");
  return said;
}

/** The person's answer to a step that is asking. False: nothing was waiting for it. */
/** The turns at work, by chat: how each is told that its mode changed. */
export const modes = new Map<string, (a: CodeAllow) => void>();
/** POST /api/code/mode {chatId, allow}: the mode picked for a chat is kept with it at once (not only with its next
 *  message), so the chat opens in it again; a turn at work follows it where it can. False: no such chat in code mode,
 *  or one that keeps going (its mode is fixed). */
export function setMode(b: any): boolean {
  const a = b?.allow as CodeAllow;
  if (typeof b?.chatId !== "string" || !["ask", "edits", "all", "plan"].includes(a)) return false;
  const live = modes.get(b.chatId);
  if (live) {
    live(a);
    return true;
  }
  const chat = readChat(b.chatId);
  if (!chat?.code || chat.loop || chat.code.allow === "loop") return false;
  if (chat.code.allow !== a) {
    chat.code.allow = a;
    writeChat(chat);
  }
  return true;
}

export function approve(a: CodeApproval): boolean {
  if (!a || typeof a.chatId !== "string" || typeof a.stepId !== "string") return false;
  const answer = waiting.get(keyOf(a.chatId, a.stepId));
  // (Not a step of code mode's: one of Archmarshal's own tools in a plain chat, own/ask.ts. Never "always".)
  if (!answer) return answerOk(a.chatId, a.stepId, a.allow === true);
  const answers: Record<string, string> = {};
  if (a.answers && typeof a.answers === "object")
    for (const [q, v] of Object.entries(a.answers)) if (typeof v === "string") answers[q] = v.slice(0, 4000);
  answer({
    chatId: a.chatId,
    stepId: a.stepId,
    allow: a.allow === true,
    always: a.always === true,
    answers,
    ...(a.then === "edits" || a.then === "ask" ? { then: a.then } : {}),
    ...(typeof a.say === "string" && a.say.trim() ? { say: a.say.trim().slice(0, 4000) } : {}),
  });
  return true;
}

/** "Don't ask again for the like of it", per chat, until the server restarts: a tool; for a command the way it starts
 *  ("npm test"), or that very command. In Keep going and Edit automatically also a program it didn't know (code/policy): from then on
 *  that program is one of the usual ones there (what it's given is still looked at). */
interface Rule {
  tool: string;
  prefix?: string;
  exact?: string;
  program?: string;
}
export const allowed = new Map<string, Rule[]>();
/** One plain command: nothing chained, piped, redirected or substituted in it (those are always asked). */
const plainCommand = (c: string) => !/[;&|<>`$(){}\r\n]/.test(c);
const starts = (c: string, prefix: string) => c === prefix || c.startsWith(`${prefix} `);

/** The rule an "always" makes of a request. For a command: the start the harness itself suggests ("npm test *"), when
 *  the command is a plain one; that exact command otherwise. */
export function ruleOf(q: any): Rule {
  const tool = String(q.tool_name);
  if (!isShell(tool)) return { tool };
  const command = String(q.input?.command || "");
  const hints: any[] = (Array.isArray(q.permission_suggestions) ? q.permission_suggestions : []).flatMap((s: any) =>
    s?.type === "addRules" && Array.isArray(s.rules) ? s.rules : [],
  );
  const hint = hints
    .map((h) =>
      h?.toolName === tool && typeof h.ruleContent === "string" ? /^(.+?)(:| )\*$/.exec(h.ruleContent)?.[1] : undefined,
    )
    .find(Boolean);
  return hint && plainCommand(command) && starts(command, hint) ? { tool, prefix: hint } : { tool, exact: command };
}
export function covered(chatId: string, q: any): boolean {
  const tool = String(q.tool_name),
    command = String(q.input?.command || "");
  return (allowed.get(chatId) || []).some(
    (r) =>
      !r.program &&
      r.tool === tool &&
      (!isShell(tool) || r.exact === command || (!!r.prefix && plainCommand(command) && starts(command, r.prefix))),
  );
}
