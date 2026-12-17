// What a chat is without its messages (ChatInfo): the little the lists, the left bar and the tools read of every chat,
// worked out from a whole chat once, so it can be kept in memory (chat-index.ts) while the chat stays on disk.
import type { ChatPlace, ProjectSummary } from "../../shared/projects";
import type { LoopStatus } from "../../shared/loop";
import type { Chat } from "../../shared/types";

type Row = ProjectSummary["chats"][number];

export interface ChatInfo {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  project?: string;
  place?: ChatPlace;
  color?: number;
  startedBy?: string;
  /** Its loop's status (Keep going), when it has a loop. */
  loop?: LoopStatus;
  /** The model of its last answer that names one. */
  model?: string;
  /** The last thing said in it, as one line (ProjectSummary). */
  last?: Row["last"];
  /** The helpers of its answers, the latest last, at most 12 (the left bar shows those of the last two weeks). */
  helpers?: NonNullable<Row["helpers"]>;
  /** Its last answer was still being written when it was saved (cut off if the server stopped then). */
  writing?: boolean;
}

/** The words of each message, for searching. */
export const textsOf = (c: Chat) =>
  c.messages.map((m) => m.text || (m.parts || []).map((p) => (p.type === "text" ? p.text : "")).join(" "));

export function infoOf(c: Chat): ChatInfo {
  const model = c.messages.findLast((m) => m.role === "assistant" && m.model)?.model,
    last = lastOf(c),
    helpers = helpersOf(c),
    end = c.messages.at(-1);
  return {
    id: c.id,
    title: c.title,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    ...(c.project ? { project: c.project } : {}),
    ...(c.place ? { place: c.place } : {}),
    ...(typeof c.color === "number" ? { color: c.color } : {}),
    ...(c.startedBy ? { startedBy: c.startedBy } : {}),
    ...(c.loop ? { loop: c.loop.status } : {}),
    ...(model ? { model } : {}),
    ...(last ? { last } : {}),
    ...(helpers.length ? { helpers } : {}),
    ...(end?.role === "assistant" && end.writing ? { writing: true } : {}),
  };
}

/** The helpers (Claude's subagents, the Task tool's steps) a chat's answers had, the latest last, at most 12. */
function helpersOf(c: Chat): NonNullable<Row["helpers"]> {
  const out: NonNullable<Row["helpers"]> = [];
  for (const m of c.messages) {
    if (m.role !== "assistant") continue;
    const at = m.at || c.updatedAt;
    for (const x of m.parts || [])
      if (
        x.type === "code" &&
        x.kind === "agent" &&
        (x.tool === "Task" || x.tool === "Agent") &&
        x.status !== "asking" &&
        x.status !== "denied"
      )
        out.push({ id: x.id, name: (x.name || x.label).slice(0, 100), at });
  }
  return out.slice(-12);
}

/** The last thing said in a chat, as one line: its last paragraph that isn't code, without the marks of markdown. */
function lastOf(c: Chat): Row["last"] {
  for (let i = c.messages.length - 1; i >= 0; i--) {
    const m = c.messages[i];
    const raw = m.text || (m.parts || []).flatMap((x) => (x.type === "text" ? [x.text] : [])).join("\n\n");
    const text =
      raw
        .replace(/```[\s\S]*?(```|$)/g, " ")
        .split(/\n\s*\n/)
        .map((x) =>
          x
            .replace(/[#>*_`|]+/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter(Boolean)
        .pop() || "";
    if (!text && !m.cut) continue;
    return {
      text: text.slice(0, 240),
      from: m.from ? "chat" : m.role,
      at: m.at || c.updatedAt,
      ...(m.cut ? { cut: true } : {}),
    };
  }
  return undefined;
}
