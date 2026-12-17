// The conductor's tools, as a built-in app: starting a background task, and passing on the person's answer to one.
import type { CodeAllow } from "../../shared/code";
import type { LiveApp, LiveTool } from "../apps/app";
import { findModel } from "../ai";
import { approve, canCode } from "../code/harness";
import * as projects from "../projects";
import { startRun } from "../runs";
import { newChat, readChat, writeChat } from "../store";
import { askingOf, MAX_STARTS, nameOf, pick, stateOf, tasksOf, whereOf } from "./tasks";
import type { TalkTurn } from "./turn";

export const str = (description: string) => ({ type: "string", description });
const words = (v: unknown, max = 100_000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** The conductor's tools, for one turn of conversation `me`: `byPerson`: the turn is the person speaking (not news). */
export function talkApp(conductor: string, t: TalkTurn): LiveApp {
  const byPerson = !t.news;
  let starts = 0;
  const tool = (
    name: string,
    label: string,
    description: string,
    parameters: object,
    run: LiveTool["run"],
  ): LiveTool => ({ name: `tasks_${name}`, label, description, parameters, hidden: false, run });
  const tools: LiveTool[] = [
    tool(
      "start",
      "Starting a task",
      `Starts a background task: a chat of its own, run by ${nameOf(t.work)}, that does the work while you keep talking. Give it the task complete: it knows nothing of this conversation. You hear back when it's done, fails, or needs the user; chat_read, chat_send and chat_stop work on it. At most ${MAX_STARTS} per turn.`,
      {
        type: "object",
        properties: {
          task: str("What to do, completely: what, where, and what to report back."),
          title: str("A short name for it, two to five words, as the user will hear it."),
        },
        required: ["task"],
      },
      async (a) => {
        const task = words(a.task),
          me = readChat(conductor);
        if (!task) throw new Error("Say what the task should do (task).");
        if (!me) throw new Error("This conversation isn't there any more.");
        if (++starts > MAX_STARTS)
          throw new Error(`At most ${MAX_STARTS} tasks can be started at once. Tell the user where things stand.`);
        const found = findModel(t.work);
        if (!found)
          throw new Error(
            `The work model ${t.work || "(none)"} isn't set up. Tell the user to pick a model in the chat.`,
          );
        const { project, folder, allow } = whereOf(me),
          coder = !!folder && canCode(found.provider),
          title = words(a.title, 80) || task.replace(/\s+/g, " ").slice(0, 50);
        const told = `${task}\n\n(You were started as a background task by a conversation with the user, who isn't reading along. When you're done, end with a short, complete report of what you did and found: it is passed on to them as it is. Don't message other chats.)`;
        let id: string;
        if (project && coder)
          id = await projects.newProjectChat(project.id, {
            model: t.work,
            allow,
            place: "folder",
            title,
            startedBy: conductor,
          });
        else {
          const c = newChat();
          Object.assign(c, { title, startedBy: conductor, ...(coder ? { code: { folder, allow } } : {}) });
          writeChat(c);
          id = c.id;
        }
        const made = readChat(id);
        if (!made) throw new Error("The task couldn't be made.");
        tasksOf(conductor).add(id);
        await startRun({
          chatId: id,
          text: told,
          images: [],
          model: t.work,
          tools: true,
          ...(coder ? { code: { folder: made.code?.folder || folder, allow } } : {}),
          from: { chatId: conductor, title: me.title },
        });
        return {
          text: `Started "${made.title}" (task ${id}) with ${nameOf(t.work)}${coder ? ` in ${made.code?.folder || folder}` : ""}. You'll hear when it's done or needs the user.`,
        };
      },
    ),
    // (Seeing, reading, telling and stopping the tasks are Archmarshal's own chat tools now, for every kind of chat:
    // chats_list with mine, chat_read, chat_send, chat_stop; own/chats.ts. A task is a chat this one started.)
    tool(
      "decide",
      "Passing on the user's answer",
      "Passes on the user's answer to a task that waits for them: allows or denies the one step it asks about (never more), or answers its question. Only with what the user said in their own latest message, never on your own.",
      {
        type: "object",
        properties: {
          task: str("The task's id or name."),
          allow: { type: "boolean", description: "true: the user said yes to it. false: they said no." },
          answer: str(
            "For a question: the user's answer in their words. For a no: what they want instead, if they said.",
          ),
        },
        required: ["task", "allow"],
      },
      async (a) => {
        if (!byPerson)
          throw new Error(
            "This turn is news from a task, not the user: ask the user, and decide only with their answer.",
          );
        const c = pick(conductor, a.task),
          step = askingOf(c);
        if (!step || stateOf(c.id).state !== "waiting")
          throw new Error(`"${c.title}" isn't waiting for an answer right now.`);
        const allow = a.allow === true || a.allow === "true",
          answer = words(a.answer, 4000);
        const said =
          step.kind === "question"
            ? allow && answer
              ? { allow: true, answers: Object.fromEntries((step.questions || []).map((q) => [q.q, answer])) }
              : { allow: false, ...(answer ? { say: answer } : {}) }
            : step.kind === "plan"
              ? { allow, then: "ask" as CodeAllow, ...(answer && !allow ? { say: answer } : {}) }
              : { allow, always: false, ...(answer && !allow ? { say: answer } : {}) };
        if (!approve({ chatId: c.id, stepId: step.id, ...said }))
          throw new Error(`"${c.title}" isn't waiting for that any more.`);
        return {
          text: allow
            ? `Passed on: "${c.title}" may go ahead with that one step.`
            : `Passed on: "${c.title}" was told no${answer ? ", with what the user wants instead" : ""}.`,
        };
      },
    ),
  ];
  return {
    id: "tasks",
    name: "Tasks",
    description: "Background tasks of a conversation",
    icon: "bot",
    guide: "",
    builtIn: true,
    url: "",
    page: "",
    version: "",
    enabled: true,
    running: true,
    problem: "",
    wants: [],
    restart: false,
    examples: [],
    grants: { models: false, gmail: false, drive: false, cloud: false },
    tools,
  };
}
