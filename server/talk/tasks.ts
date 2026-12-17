// The tasks a conversation started: which they are, how each stands, what one waits for, and the news of it.
import type { CodeAllow, CodeStep } from "../../shared/code";
import type { Chat } from "../../shared/types";
import * as projects from "../projects";
import { lastAnswer, runStates } from "../runs";
import { type ChatInfo, chatInfo, chatInfos, readChat } from "../store";

export const MAX_STARTS = 4;
/** The tasks each conversation started (by its chat), as far as this server knows; read from the chats once. */
export const started = new Map<string, Set<string>>();
export function tasksOf(conductor: string): Set<string> {
  let s = started.get(conductor);
  if (!s) {
    s = new Set(
      chatInfos()
        .filter((c) => c.startedBy === conductor)
        .map((c) => c.id),
    );
    started.set(conductor, s);
  }
  return s;
}

export const nameOf = (id: string) => id.slice(id.indexOf("::") + 2) || id;
/** What a task is doing now. */
export function stateOf(id: string) {
  const r = runStates().find((x) => x.chatId === id);
  return { state: r?.state || "idle", doing: (r?.state !== "idle" && r?.doing) || "" };
}
/** Where the conversation's tasks work: the chat's project, its folder, or nowhere (plain chats with the apps). */
export function whereOf(me: Chat) {
  const project = me.project ? projects.readProject(me.project) : null;
  const folder = me.place?.path || me.code?.folder || project?.folder || "";
  // (Bypass is never reached by voice: a task asks for what isn't plainly safe. Plan mode and Keep going aren't for tasks.)
  const was: CodeAllow = me.code?.allow || project?.defaults.allow || "ask";
  const allow: CodeAllow = was === "all" ? "edits" : was === "edits" ? "edits" : "ask";
  return { project, folder, allow };
}

/** The task a model means: by its id (or the start of it), or its title. */
export function pick(conductor: string, said: unknown): Chat {
  const q = String(said || "").trim(),
    all = [...tasksOf(conductor)].map(chatInfo).filter((c): c is ChatInfo => !!c);
  if (!q) throw new Error("Say which task: its id or its title (tasks_list).");
  const hit =
    all.find((c) => c.id === q) ||
    all.find((c) => c.title.toLowerCase() === q.toLowerCase()) ||
    all
      .filter((c) => c.id.startsWith(q) || c.title.toLowerCase().includes(q.toLowerCase()))
      .find((_, i, l) => l.length === 1);
  const chat = hit && readChat(hit.id);
  if (!chat) throw new Error(`There is no task "${q.slice(0, 80)}". tasks_list shows the ones there are.`);
  return chat;
}

/** The step a task waits on the person for, if any (saved with the chat while it asks). */
export function askingOf(task: Chat): CodeStep | null {
  const parts = task.messages.at(-1)?.parts || [];
  for (const p of parts) if (p.type === "code" && p.status === "asking") return p;
  // (One of Archmarshal's own tools in a task that is a plain chat: answered the same way, server/own/tools/.)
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
    .map(chatInfo)
    .filter((c): c is ChatInfo => !!c)
    .slice(-8)
    .map((c) => `- ${c.id.slice(0, 8)} "${c.title}": ${stateOf(c.id).state}`);
  return now.length ? `Your tasks so far:\n${now.join("\n")}` : "";
}
