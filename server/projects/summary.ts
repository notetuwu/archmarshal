// A project as the left bar lists it: its chats, each with where it works, what it's doing and what it said last.
// Read from the chats' index (server/store/chat-index.ts), never from the chats' files.
import { chatInfo } from "../store";
import { runStates } from "../runs";
import type { ChatRun, Project, ProjectSummary } from "../../shared/projects";

/** A project as the left bar lists it: its chats that still exist, each with where it works and what it's doing. */
export function summary(p: Project, runs = new Map(runStates().map((r) => [r.chatId, r]))): ProjectSummary {
  const since = Date.now() - 14 * 24 * 3600_000;
  const chats = p.chats.flatMap((id): ProjectSummary["chats"] => {
    const c = chatInfo(id);
    if (!c || c.project !== p.id) return [];
    const run: ChatRun = runs.get(id) ?? {
      chatId: id,
      state: "idle",
      since: c.updatedAt,
      ...(c.startedBy ? { startedBy: c.startedBy } : {}),
    };
    const model = run.model ?? c.model,
      // (The helpers of its answers of the last two weeks.)
      helpers = (c.helpers || []).filter((h) => h.at >= since);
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
        ...(c.last ? { last: c.last } : {}),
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
