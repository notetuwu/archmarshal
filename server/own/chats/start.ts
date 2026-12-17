// Starting a chat (chat_start), in the modes this chat may start one in.
import type { CodeAllow } from "../../../shared/code";
import type { Chat } from "../../../shared/types";
import { findModel } from "../../ai";
import { canCode } from "../../code/harness";
import * as projects from "../../projects";
import { projectsChanged, startRun } from "../../runs";
import { chatInfo, newChat, readChat, readSettings, writeChat } from "../../store";
import type { OwnContext, OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { me, pickProject, turnFor } from "./pick";
import { text, quote, said, MAX_STARTS, str, yes, MAX_LEVELS, modelOf, madeOf, nameOf } from "./helpers";
import { levelOf, turnOf, answerOf } from "./limits";

// ---- The modes a chat may start one in ------------------------------------------------------------------------------

const RANK: Record<string, number> = { plan: 0, ask: 1, edits: 2, all: 3, loop: 2 };
const MODE_WORDS: Record<string, string> = {
  plan: "it plans first and asks before it changes anything",
  ask: "it asks before it changes anything",
  edits: "it edits files without asking, and asks for the rest",
};
/** The most a new code chat may be allowed, started by this one: what it has itself, never Bypass; a chat that isn't in
 *  code mode, or the conductor, at most asks. */
function mostOf(me: Chat | null, ctx: OwnContext): CodeAllow {
  if (ctx.kind !== "code" || !me?.code) return "ask";
  return RANK[me.code.allow] >= RANK.edits ? "edits" : me.code.allow === "plan" ? "plan" : "ask";
}

export const start: OwnTool = {
  name: "chat_start",
  label: ["Start a chat", "Starting a chat", "Started a chat"],
  kinds: ["chat", "code"],
  risk: "changes Archmarshal",
  about: (a) => text(a.title) || quote(said(a.message), 40),
  description: `Starts a new chat with a first message, which it answers by itself while you go on: a plain chat (with the user's apps), or a chat in a project (in code mode, in the project's folder or in a copy of its own). In a code chat of a project, without project: a worker in this project, in parallel to you, without asking the user (at most ${MAX_STARTS} per turn). Any other is asked of the user first. The new chat knows nothing of this conversation: say everything in the message. Afterwards the chat shows a card that opens it; don't go there for the user.`,
  parameters: {
    type: "object",
    properties: {
      message: str(
        "The first message: complete, as the new chat knows nothing else. For a worker: what to do, where, and what to report back.",
      ),
      project: str(
        'A project\'s name or id: the chat works in it, in code mode. "none": a plain chat. Left out: in a code chat of a project, that project; elsewhere a plain chat.',
      ),
      model: str(
        "The model's id (as the model picker lists them, e.g. claude-code::sonnet). Left out: the project's usual one, else this chat's.",
      ),
      title: str("A short name for the chat, as the user will see it in the list."),
      mode: {
        type: "string",
        enum: ["plan", "ask", "edits"],
        description:
          "In a project: how much it may do without asking. plan: it plans first; ask: it asks before every change; edits: it edits files by itself. At most what this chat has; Bypass is never offered. Left out: the project's usual mode, within that.",
      },
      place: {
        type: "string",
        enum: ["folder", "worktree"],
        description:
          "In a project: folder (default) works in the project's folder itself; worktree in a copy of its own (a git worktree on its own branch), so its changes can't collide with others'.",
      },
      wait: {
        type: "boolean",
        description:
          "true: this call returns only once the new chat has finished, with its answer (this can take minutes). false (default): at once.",
      },
    },
    required: ["message"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const self = me(ctx),
      message = said(a.message),
      wait = yes(a.wait);
    if (!self) throw new Refused("This chat isn't there any more.");
    if (!message) throw new Refused("Say what the new chat should be told first (message).");
    if (levelOf(self) >= MAX_LEVELS - 1)
      throw new Refused(
        "This chat was itself started by a chat that was started by a chat: it can't start more. Do the work yourself, or report back.",
      );
    if (turnOf(ctx.chatId).starts >= MAX_STARTS)
      throw new Refused(`At most ${MAX_STARTS} chats can be started in one turn.`);
    const pj =
      text(a.project).toLowerCase() === "none"
        ? null
        : text(a.project)
          ? pickProject(a.project)
          : ctx.kind === "code" && self.project
            ? projects.readProject(self.project)
            : null;
    const model = text(a.model) || pj?.defaults.model || modelOf(self) || readSettings().ai.defaultModel,
      found = findModel(model);
    if (!found) throw new Refused(`There is no model "${model}". Say one the model picker lists.`);
    if (pj && !canCode(found.provider))
      throw new Refused(`${model} can't work in a folder, so it can't be a chat of a project. Pick one that can code.`);
    const most = mostOf(self, ctx),
      asked = text(a.mode).toLowerCase();
    if (asked === "all" || asked === "bypass")
      throw new Refused("Starting a chat in Bypass isn't offered. Use edits at most.");
    if (asked && !(asked in MODE_WORDS)) throw new Refused("The mode is plan, ask or edits.");
    if (asked && RANK[asked] > RANK[most])
      throw new Refused(
        `This chat may start one in ${most === "plan" ? "plan mode" : most === "ask" ? "plan or ask mode" : "plan, ask or edits mode"} at most.`,
      );
    const usual = (pj?.defaults.allow || "ask") as CodeAllow,
      allow: CodeAllow = (asked as CodeAllow) || (RANK[usual] > RANK[most] || usual === "loop" ? most : usual);
    const place = a.place === "worktree" ? "worktree" : "folder",
      title = text(a.title, 80);
    // (A worker of a code chat in its own project, as chat_start always did: not asked.)
    const worker = ctx.kind === "code" && !!self.project && pj?.id === self.project;
    const go = async (): Promise<OwnResult> => {
      const t = turnOf(ctx.chatId);
      if (t.starts >= MAX_STARTS) throw new Refused(`At most ${MAX_STARTS} chats can be started in one turn.`);
      t.starts++;
      const from = { chatId: self.id, title: chatInfo(self.id)?.title || self.title };
      let id: string;
      if (pj)
        id = await projects.newProjectChat(pj.id, {
          model,
          allow,
          place,
          ...(title ? { title } : {}),
          startedBy: self.id,
        });
      else {
        const c = newChat();
        Object.assign(c, { ...(title ? { title } : {}), startedBy: self.id });
        writeChat(c);
        id = c.id;
      }
      const made = readChat(id);
      if (!made) throw new Refused("The chat couldn't be made.");
      const told = worker
        ? `${message}\n\n(You were started by that chat as a worker for this task${made.place?.kind === "worktree" ? ", in a copy of the project of your own (a git worktree): change files only there" : ""}. ${wait ? "It waits for you: your final answer is handed back to it as it is, so end with a short, complete report of what you did and found." : `It doesn't wait: when you're done, send it a short, complete report with chat_send to chat ${self.id}.`})`
        : `${message}${wait ? "\n\n(That chat waits for your answer: it is handed back to it as it is.)" : ""}`;
      await startRun({ ...turnFor(made, model), model, text: told, from });
      const now = readChat(id) || made;
      if (pj) projectsChanged(ctx.chatId, `Started the chat ${now.title}`);
      if (!wait)
        return {
          text: `Started "${now.title}" (chat ${id}) with ${model}${pj ? ` in the project "${pj.name}"` : ""}. It works by itself${worker ? " and will send you its report; chats_list shows how it's doing" : ""}. The chat shows a card that opens it: tell the user in a sentence, and don't go there for them.`,
          made: madeOf(now),
        };
      return {
        text: `"${now.title}" (chat ${id}) is done. Its answer:\n\n${await answerOf(self.id, id, ctx.signal)}`,
        made: madeOf(now),
      };
    };
    if (worker) return go();
    return {
      ask: `Start a new chat${title ? ` "${title}"` : ""}${pj ? ` in the project "${pj.name}"${place === "worktree" ? " (in a copy of its own)" : ""}, where ${MODE_WORDS[allow] || "it asks before it changes anything"},` : ""} with ${nameOf(model)}, and send it: "${quote(message)}"?`,
      go,
    };
  },
};
