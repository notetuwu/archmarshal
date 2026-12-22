// Who sits on the idle board: the chats the person started, hasn't opened for days, and has started others since.
import { onBoard } from "../../../shared/office";
import type { SeatState } from "../office-art";
import { STARTED_SINCE, UNOPENED, type PChat } from "./types";

export function idleBoard(
  chats: PChat[],
  seenAt: Record<string, number>,
  stateOf: (c: PChat) => SeatState,
  now = Date.now(),
): Set<string> {
  const board = chats.filter(onBoard);
  const idle = board.filter((c) => {
    if (stateOf(c) !== "idle") return false;
    const last = Math.max(seenAt[c.id] ?? 0, c.updatedAt);
    return now - last >= UNOPENED && board.filter((o) => o.createdAt > last).length >= STARTED_SINCE;
  });
  return new Set(idle.map((c) => c.id));
}
