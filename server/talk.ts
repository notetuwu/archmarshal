// Conversation mode (src/voice/Talk.tsx): the person talks with a chat, and it talks back, while the work is done in
// the background. One model can't do both at once (a model on this computer answers one request at a time), so the
// chat's turns are answered by the conversation model (Settings → Conversation mode; the chat's own by default), which
// doesn't do the work itself: it hands each task to a background chat run by the work model (the one picked in the
// chat), through the tools below, given to it as a built-in app the way the apps' tools are (agent mode). The tasks are
// ordinary chats, started as a project's chat_start starts a worker (server/code/mcp.ts): in the chat's project, or in
// its folder, or without a folder as a plain chat with the apps. Whatever they do is shown and asked as in any chat.
//
// The page hears what the tasks do from the runs (/api/runs/watch, as the island does) and, at a quiet moment, sends
// the conductor a turn with the news (`talk.news`): finished, failed, asks something, wants an OK. For an OK the
// conductor asks the person aloud; their answer in their next message lets it allow or deny that one step
// (tasks_decide): never "always", never in a turn that is news, and only what the harness asks the person at all
// (anything its rules refuse is refused before it asks).
//
//   GET /api/talk/:chatId/tasks         → [{chatId, title, state, doing}]: the tasks this chat started
//   GET /api/talk/:chatId/news/:taskId  → {text, title}: what the conductor is told of a task now
import type { CodeAllow, CodeStep } from "../shared/code";
import type { Chat } from "../shared/types";
import { mannerLines, mannerOf, type MannerTurn } from "../shared/manner";
import type { LiveApp, LiveTool } from "./apps/app";
import { findModel } from "./ai";
import { approve, canCode } from "./code/harness";
import * as projects from "./projects";
import { lastAnswer, runStates, startRun } from "./runs";
import fs from "node:fs";
import path from "node:path";
import { allChats, DATA, newChat, readChat, readSettings, writeChat } from "./store";

/** What the page's conversation mode did (voice/listen.ts talkLog): added to data/logs/talk.log, which is kept under
 *  about 2 MB. For finding a fault afterwards; it never leaves this computer. */
export function talkLogged(b: unknown) {
  const rows = Array.isArray((b as { rows?: unknown })?.rows)
    ? (b as { rows: { t?: number; a?: number; ev?: string; x?: string }[] }).rows.slice(0, 200)
    : [];
  if (!rows.length) return;
  try {
    const file = path.join(DATA, "logs", "talk.log");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 2_000_000) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(
      file,
      rows
        .map(
          (r) =>
            `${new Date(Number(r.t) || Date.now()).toISOString()} ${String(r.ev || "").slice(0, 40)} ${String(r.x || "")
              .slice(0, 600)
              .replace(/\s+/g, " ")}`,
        )
        .join("\n") + "\n",
    );
  } catch {
    /* a log that can't be written is no reason to fail */
  }
}

/** What a turn in conversation mode carries: the work model the tasks are run by, for a turn that is news about a
 *  task (not the person speaking) that task, the manner it's spoken in (shared/manner.ts; none: Plain), and whether
 *  the model thinks before it answers (false: it's told not to, and its thinking is left out of the chat). */
export interface TalkTurn {
  work: string;
  news?: string;
  manner?: MannerTurn;
  think?: boolean;
  /** How much of the conversation it keeps in mind, in tokens, before the older part is summed up (unset: as in any chat). */ most?: number;
  /** Only talking (the Agent switch off): no tools, no tasks. */ just?: boolean;
}

/** The conversation part of a request's body, checked. */
export function talkOf(b: any): TalkTurn | undefined {
  const t = b?.talk;
  if (!t || typeof t.work !== "string") return undefined;
  const manner = mannerOf(t.manner);
  return {
    work: t.work.slice(0, 200),
    ...(typeof t.news === "string" && /^[\w-]{1,80}$/.test(t.news) ? { news: t.news } : {}),
    ...(manner ? { manner } : {}),
    ...(typeof t.think === "boolean" ? { think: t.think } : {}),
    ...(b.tools === false ? { just: true } : {}),
    ...(Number(t.most) > 0 ? { most: Math.max(4000, Math.min(200_000, Math.round(Number(t.most)))) } : {}),
  };
}

const MAX_STARTS = 4;
/** The tasks each conversation started (by its chat), as far as this server knows; read from the chats once. */
const started = new Map<string, Set<string>>();
function tasksOf(conductor: string): Set<string> {
  let s = started.get(conductor);
  if (!s) {
    s = new Set(
      allChats()
        .filter((c) => c.startedBy === conductor)
        .map((c) => c.id),
    );
    started.set(conductor, s);
  }
  return s;
}

const nameOf = (id: string) => id.slice(id.indexOf("::") + 2) || id;
/** What a task is doing now. */
function stateOf(id: string) {
  const r = runStates().find((x) => x.chatId === id);
  return { state: r?.state || "idle", doing: (r?.state !== "idle" && r?.doing) || "" };
}
/** Where the conversation's tasks work: the chat's project, its folder, or nowhere (plain chats with the apps). */
function whereOf(me: Chat) {
  const project = me.project ? projects.readProject(me.project) : null;
  const folder = me.place?.path || me.code?.folder || project?.folder || "";
  // (Bypass is never reached by voice: a task asks for what isn't plainly safe. Plan mode and Keep going aren't for tasks.)
  const was: CodeAllow = me.code?.allow || project?.defaults.allow || "ask";
  const allow: CodeAllow = was === "all" ? "edits" : was === "edits" ? "edits" : "ask";
  return { project, folder, allow };
}

/** The task a model means: by its id (or the start of it), or its title. */
function pick(conductor: string, said: unknown): Chat {
  const q = String(said || "").trim(),
    all = [...tasksOf(conductor)].map((id) => readChat(id)).filter((c): c is Chat => !!c);
  if (!q) throw new Error("Say which task: its id or its title (tasks_list).");
  const hit =
    all.find((c) => c.id === q) ||
    all.find((c) => c.title.toLowerCase() === q.toLowerCase()) ||
    all
      .filter((c) => c.id.startsWith(q) || c.title.toLowerCase().includes(q.toLowerCase()))
      .find((_, i, l) => l.length === 1);
  if (!hit) throw new Error(`There is no task "${q.slice(0, 80)}". tasks_list shows the ones there are.`);
  return hit;
}

/** The step a task waits on the person for, if any (saved with the chat while it asks). */
export function askingOf(task: Chat): CodeStep | null {
  const parts = task.messages.at(-1)?.parts || [];
  for (const p of parts) if (p.type === "code" && p.status === "asking") return p;
  // (One of Archmarshal's own tools in a task that is a plain chat: answered the same way, server/own/tools.ts.)
  for (const p of parts)
    if (p.type === "tool" && p.status === "asking")
      return {
        type: "code",
        id: p.id,
        tool: p.name,
        kind: "other",
        label: p.ask || p.label,
        status: "asking",
        once: true,
        ...(p.ask ? { ask: p.ask } : {}),
      };
  return null;
}
/** What it waits for, in words the conductor can say. */
export function askWords(s: CodeStep): string {
  if (s.kind === "question")
    return `It asks: ${(s.questions || []).map((q) => `${q.q}${q.options.length ? ` (answers: ${q.options.map((o) => o.label).join(" / ")})` : ""}`).join(" ") || s.label}`;
  if (s.kind === "plan") return `It has a plan to approve before it starts:\n${(s.plan || "").slice(0, 1500)}`;
  return `It wants to: ${s.ask || s.label}${s.command ? ` (${s.command.slice(0, 300)})` : s.file ? ` (${s.file})` : ""}${s.note ? `. Why it asks: ${s.note}` : ""}`;
}

/** The message a task's news is to the conductor; null: nothing new to say of it. */
export function newsOf(conductor: string, taskId: string): { text: string; title: string } | null {
  const task = readChat(taskId);
  if (!task || task.startedBy !== conductor) return null;
  const { state, doing } = stateOf(taskId),
    title = task.title;
  if (state === "working") return null;
  if (state === "waiting") {
    const s = askingOf(task);
    return { title, text: `Waiting for the person. ${s ? askWords(s) : doing}` };
  }
  if (state === "error") return { title, text: `Stopped with an error: ${doing || "unknown"}` };
  return { title, text: `Finished. Its report:\n${lastAnswer(taskId).slice(0, 3000)}` };
}

/** How the conversation's tasks stand, for the model: with the person's message, never in the instructions, which would
 *  make a model on this computer read everything again whenever a task moves on (chat.ts, `note`). */
export function tasksNow(me: Chat): string {
  const now = [...tasksOf(me.id)]
    .map((id) => readChat(id))
    .filter((c): c is Chat => !!c)
    .slice(-8)
    .map((c) => `- ${c.id.slice(0, 8)} "${c.title}": ${stateOf(c.id).state}`);
  return now.length ? `Your tasks so far:\n${now.join("\n")}` : "";
}

/** What the conversation model is told besides the conversation. The manner comes first and the rules after it, which
 *  say they win over it (shared/manner.ts). */
export function talkSystem(me: Chat, t: TalkTurn, apps: LiveApp[] = []): string {
  const brand = readSettings().theme.brand,
    { project, folder } = whereOf(me);
  return [
    `You are ${brand}, talking with the user by voice. Everything you write is spoken aloud. Today is ${new Date().toISOString().slice(0, 10)}.`,
    mannerLines(t.manner),
    "Answer in one to three short sentences of plain speech, at most about 40 words, unless the user asks for more. Make the first sentence very short, a few words: it's spoken while the rest is still being made. No lists, no code, no markdown, no headings, no links, no emoji. Say what you are doing and what you need. Don't read out file paths or ids.",
    t.just
      ? "You have no tools in this conversation: you only talk. Asked to do something on the computer or to look something up, say in a few words that switching on Agent in the message box lets you."
      : `Showing the user something or looking something up you do yourself, at once, with a tool: taking them to a place or an app (go_to), and the apps' own tools, which can show their page at what was asked for and answer questions from the user's data. Anything that takes real work (changing files, a long analysis, research, writing something long) you hand to a background task with tasks_start, then say in a sentence that it's under way; when it's done, say what came of it in a sentence or two. The user keeps talking with you while tasks run. Your tasks are chats you started: chats_list (with mine) and chat_read say how they are doing, chat_send adds to a task's instructions, chat_stop stops one. Tasks are done by ${nameOf(t.work)}${project ? ` in the project ${project.name}` : folder ? ` in the folder ${folder}` : ", without a folder (it can use the user's apps)"}. Small talk and quick questions you know the answer to you answer yourself.`,
    apps.length
      ? `The user's apps, whose tools you have:\n${apps.map((a) => `- ${a.name}: ${a.guide || a.description}`).join("\n")}\nAn app's tool result is often shown to the user as a card or on the app's page: then don't read it out, say in a sentence what they're looking at or the one thing that matters.`
      : "",
    t.just
      ? ""
      : 'Your words are spoken as you write them. Before a tool call write one short sentence ("Opening Finance now.", "I\'ll start that now."), which is spoken while the tool runs; don\'t say it again after the tool has answered, say only what\'s new. A message that starts with "Message from" is news from one of your tasks, not the user: tell the user in a sentence or two what came of it, or that it failed and what could be done. When a task waits for the user\'s OK or answer, ask the user in one short question. Only after the user answered that in their own message, call tasks_decide: yes allows that one step only, no denies it. Never decide in their place, and never in a turn that is news from a task.',
    readSettings().ai.instructions,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const str = (description: string) => ({ type: "string", description });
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

/** Archmarshal's own tools the conversation has at hand; the others are in the list (tuck). */
const AT_HAND = new Set([
  "go_to",
  "terminal_run",
  "screen_look",
  "chats_list",
  "chat_read",
  "chat_send",
  "chat_stop",
  "projects_list",
  "settings_read",
  "setting_change",
  "change_confirm",
]);
/** An app whose tools' descriptions are longer than this (in characters) has them in the list. */
const BIG_APP = 8000;
const sizeOf = (t: LiveTool) => t.name.length + t.description.length + JSON.stringify(t.parameters).length;

/** The conversation's tools, with the ones it rarely needs kept as a list of names: what the model reads before its
 *  first word is most of what a spoken answer waits for (93 tools were 27,000 tokens on 2026-12-14, 13 s of reading, the
 *  trip planner's half of it). Nothing is taken away: `tools_show` tells how a listed tool is called, and `tools_use`
 *  calls it (chat.ts takes it for a call of that tool itself, so it's shown, asked and answered as ever). The answer
 *  of tools_show is added at the end, where adding costs little; the tools given never change because of it. */
export function tuck(apps: LiveApp[]): LiveApp[] {
  const listed: { app: LiveApp; tools: LiveTool[] }[] = [];
  const out = apps.map((a) => {
    const shown = a.tools.filter((t) => !t.hidden);
    const away =
      a.id === "archmarshal"
        ? shown.filter((t) => !AT_HAND.has(t.name))
        : a.id === "skills" || (a.id !== "tasks" && shown.reduce((n, t) => n + sizeOf(t), 0) > BIG_APP)
          ? shown
          : [];
    if (!away.length) return a;
    listed.push({ app: a, tools: away });
    return { ...a, tools: a.tools.map((t) => (away.includes(t) ? { ...t, listed: true } : t)) };
  });
  if (!listed.length) return out;
  const all = listed.flatMap((l) => l.tools),
    first = (t: LiveTool) =>
      t.description
        .split(/(?<=[.:;])\s|\n/)[0]
        .replace(/[.:;]$/, "")
        .slice(0, 70);
  const tool = (
    name: string,
    label: string,
    description: string,
    parameters: object,
    run: LiveTool["run"],
  ): LiveTool => ({ name, label, description, parameters, hidden: false, saying: "One moment", run });
  const tools = [
    tool(
      "tools_show",
      "Looking up a tool",
      `Tells how tools of this list are called, before you use them with tools_use. You have all of these, too: never say you can't do something that is in here.\n${listed.map((l) => `${l.app.name}:\n${l.tools.map((t) => `- ${t.name}: ${first(t)}`).join("\n")}`).join("\n")}`,
      {
        type: "object",
        properties: { tools: { type: "array", items: { type: "string" }, description: "The names, one to four." } },
        required: ["tools"],
      },
      async (a) => {
        const names = (Array.isArray(a.tools) ? a.tools : String(a.tools || "").split(/[\s,]+/))
            .map(String)
            .slice(0, 4),
          hit = names.map((n) => all.find((t) => t.name === n)).filter((t): t is LiveTool => !!t);
        if (!hit.length) throw new Error("None of those is in the list. Take the names as they stand there.");
        return {
          text: `${hit.map((t) => `${t.name}: ${t.description}\nArguments (JSON Schema): ${JSON.stringify(t.parameters)}`).join("\n\n")}\n\nCall one with tools_use: its name as tool, its arguments as args.`,
        };
      },
    ),
    tool(
      "tools_use",
      "Using a tool",
      "Calls a tool of the list of tools_show. Look up how it's called first (tools_show), unless you did so earlier in this conversation.",
      {
        type: "object",
        properties: {
          tool: str("Its name."),
          args: { type: "object", description: "Its arguments, as tools_show told them." },
        },
        required: ["tool"],
      },
      async () => {
        throw new Error("Say which tool (tool): a name from the list of tools_show.");
      },
    ),
  ];
  return [
    ...out,
    {
      ...out[0],
      id: "tools",
      name: "More tools",
      description: "The tools used less often",
      icon: "wrench",
      guide: "",
      tools,
    },
  ];
}

/** /api/talk/… False: not one of them. */
export function handleTalk(method: string, p: string, json: (status: number, body: unknown) => void): boolean {
  const m = p.match(/^\/api\/talk\/([\w-]+)\/(tasks|news\/([\w-]+))$/);
  if (!m || method !== "GET") return false;
  if (m[2] === "tasks") {
    const list = [...tasksOf(m[1])]
      .map((id) => readChat(id))
      .filter((c): c is Chat => !!c)
      .map((c) => ({ chatId: c.id, title: c.title, ...stateOf(c.id) }));
    json(200, list);
    return true;
  }
  const n = newsOf(m[1], m[3]);
  json(n ? 200 : 404, n || { error: "Nothing new of that task." });
  return true;
}
