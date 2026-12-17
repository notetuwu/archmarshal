// A project as the left bar lists it: its chats, each with where it works, what it's doing and what it said last.
import { readChat } from "../store";
import { runStates } from "../runs";
import type { ChatRun, Project, ProjectSummary } from "../../shared/projects";
import type { Chat } from "../../shared/types";

/** A project as the left bar lists it: its chats that still exist, each with where it works and what it's doing. */
export function summary(p: Project, runs = new Map(runStates().map((r) => [r.chatId, r]))): ProjectSummary {
  const chats = p.chats.flatMap((id): ProjectSummary["chats"] => {
    const c = readChat(id);
    if (!c || c.project !== p.id) return [];
    const run: ChatRun = runs.get(id) ?? {
      chatId: id,
      state: "idle",
      since: c.updatedAt,
      ...(c.startedBy ? { startedBy: c.startedBy } : {}),
    };
    const model = run.model ?? [...c.messages].reverse().find((m) => m.model)?.model;
    const last = lastOf(c),
      helpers = helpersOf(c);
    return [
      {
        id,
        title: c.title,
        updatedAt: c.updatedAt,
        ...(model ? { model } : {}),
        place: c.place ?? { kind: "folder", path: p.folder },
        run,
        ...(c.startedBy ? { startedBy: c.startedBy } : {}),
        color: c.color ?? 0,
        ...(last ? { last } : {}),
        ...(helpers.length ? { helpers } : {}),
      },
    ];
  });
  return {
    id: p.id,
    name: p.name,
    folder: p.folder,
    updatedAt: p.updatedAt,
    ...(p.folders?.length ? { folders: p.folders } : {}),
    chats,
  };
}

/** The helpers (Claude's subagents, the Task tool's steps) a chat's answers of the last two weeks had, the latest last. */
function helpersOf(c: Chat): NonNullable<ProjectSummary["chats"][number]["helpers"]> {
  const since = Date.now() - 14 * 24 * 3600_000,
    out: NonNullable<ProjectSummary["chats"][number]["helpers"]> = [];
  for (const m of c.messages) {
    const at = m.at || c.updatedAt;
    if (m.role !== "assistant" || at < since) continue;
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
function lastOf(c: Chat): ProjectSummary["chats"][number]["last"] {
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
