// Everyone in a project's office: its chats, and the helpers (Claude's subagents) that those at work have in this turn.
import type { ChatRun } from "../../../shared/projects";
import type { PChat } from "./types";

// Everyone: the project's chats, and the helpers (Claude's subagents) that those at work have in this turn. A helper
// is drawn as an agent its chat started; once the turn is over it stays at its desk, idle, as long as an idle agent
// would (the chat's helpers of the last two weeks, from what its answers kept).
/** `bosses`: each helper's chat; `past`: the helpers of turns that are over; `all`: what everyone is doing. */
export function everyone(list: PChat[], runs: Record<string, ChatRun>) {
  const chats: PChat[] = [...list],
    bosses = new Map<string, string>(),
    past = new Set<string>(),
    all = { ...runs };
  for (const c of list) {
    const live = runs[c.id]?.helpers || [];
    for (const h of live) {
      const id = `${c.id}/${h.id}`;
      bosses.set(id, c.id);
      chats.push({
        id,
        title: h.name,
        createdAt: h.since,
        updatedAt: h.since,
        model: c.model,
        place: c.place,
        run: c.run,
        startedBy: c.id,
        color: c.color,
      });
      all[id] = {
        chatId: id,
        state: h.state === "done" ? "idle" : h.state,
        since: h.since,
        ...(h.doing ? { doing: h.doing } : {}),
      };
    }
    for (const h of c.helpers || []) {
      const id = `${c.id}/${h.id}`;
      if (bosses.has(id)) continue;
      bosses.set(id, c.id);
      past.add(id);
      chats.push({
        id,
        title: h.name,
        createdAt: h.at,
        updatedAt: h.at,
        model: c.model,
        place: c.place,
        run: c.run,
        startedBy: c.id,
        color: c.color,
      });
    }
  }
  return { chats, bosses, past, all };
}
