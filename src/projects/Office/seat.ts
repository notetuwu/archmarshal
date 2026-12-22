// Who sits where in the office: the board first (the chats the person started), then the person's rooms, then the
// open office, and last the idle board (idle-board.ts); everyone keeps their desk, a newcomer takes the next one, and an
// idle chat keeps its desk a while.
import type { TFunction } from "i18next";
import { onBoard, seatOf, type ProjectOffice } from "../../../shared/office";
import { sizeFor, type RoomLook, type SeatState } from "../office-art";
import { cellFor } from "../office-pixel";
import { idleBoard } from "./idle-board";
import { AT_LEAST, AT_MOST, BOARD, IDLE_BOARD, RECENT, type PChat } from "./types";

/** A room as it's drawn: its look, and the chats at its desks in their order. */
export interface SeatedRoom {
  id: string;
  look: RoomLook & { short?: string };
  chats: PChat[];
}

/** What the rooms are called that aren't the person's. */
export const roomNames = (t: TFunction<"projects">) => ({
  board: t("office.board"),
  boardLong: t("office.boardLong"),
  idleBoard: t("office.idleBoard"),
  idleBoardLong: t("office.idleBoardLong"),
  others: t("office.others"),
  sweatshop: t("office.sweatshop"),
});

/** The rooms with their people, and how many are away (idle too long to keep a desk). `desks`: who sat where, by room,
 *  brought up to date here. `names`: the boards' names, short and long, and the open office's, with rooms and without. */
export function seatRooms({
  chats,
  byId,
  kept,
  seenAt,
  stateOf,
  desks,
  width,
  neon,
  names,
}: {
  chats: PChat[];
  byId: Map<string, PChat>;
  kept: ProjectOffice;
  seenAt: Record<string, number>;
  stateOf: (c: PChat) => SeatState;
  desks: Map<string, string[]>;
  width: number;
  neon: boolean;
  names: ReturnType<typeof roomNames>;
}): { rooms: SeatedRoom[]; away: number } {
  const now = Date.now();
  const seated = new Map<string, PChat[]>([
    ...kept.rooms.map((r) => [r.id, []] as [string, PChat[]]),
    ["", []],
    [BOARD, []],
    [IDLE_BOARD, []],
  ]);
  const unopened = idleBoard(chats, seenAt, stateOf);
  for (const c of chats)
    seated.get(unopened.has(c.id) ? IDLE_BOARD : onBoard(c) ? BOARD : seatOf(c, kept, byId))!.push(c);
  let away = 0;
  // (The boards have a seat for every chat the person started, idle or not. An agents' room keeps its idle ones a while.)
  const people = (room: string): PChat[] => {
    const all = seated.get(room)!,
      busy = all.filter((c) => stateOf(c) !== "idle"),
      top = room === BOARD || room === IDLE_BOARD;
    const rest = all
      .filter((c) => !busy.includes(c))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, top ? undefined : Math.max(0, AT_MOST - busy.length));
    const here = [...busy, ...rest.filter((c, i) => top || now - c.updatedAt < RECENT || busy.length + i < AT_LEAST)],
      ids = new Set(here.map((c) => c.id));
    away += all.length - here.length;
    const was = (desks.get(room) || []).filter((id) => ids.has(id));
    const order = [...was, ...here.map((c) => c.id).filter((id) => !was.includes(id))];
    desks.set(room, order);
    return order.map((id) => byId.get(id)!);
  };
  const look = kept.open || { kind: "general" as const, colour: "slate" as const };
  const rooms: SeatedRoom[] = [
    {
      id: BOARD,
      look: {
        name: neon && width < 360 ? names.board : names.boardLong,
        short: names.board,
        kind: "board",
        colour: "gold",
      },
      chats: people(BOARD),
    },
  ];
  for (const r of kept.rooms)
    rooms.push({ id: r.id, look: { name: r.name, kind: r.kind, colour: r.colour }, chats: people(r.id) });
  // (The open office: every agent's when there are no rooms, else only there while someone sits in it.)
  const others = people("");
  if (!kept.rooms.length || others.length)
    rooms.push({
      id: "",
      look: { name: kept.rooms.length ? names.others : names.sweatshop, ...look },
      chats: others,
    });
  const unopenedOnes = people(IDLE_BOARD);
  if (unopenedOnes.length)
    rooms.push({
      id: IDLE_BOARD,
      look: {
        name: neon && width < 360 ? names.idleBoard : names.idleBoardLong,
        short: names.idleBoard,
        kind: "board",
        colour: "slate",
      },
      chats: unopenedOnes,
    });
  return { rooms, away };
}

/** How big the desks are in the glowing style (`size`) and a cell of the pixel art (`cell`), for the rooms to fit
 *  into the floor's height `high` (less a line for who's away), at `px` pixels wide, `width` in the rooms' units. */
export function sizesFor(rooms: SeatedRoom[], away: number, px: number, high: number, width: number) {
  const unit = px / width || 1;
  const size = sizeFor(
    rooms.map((r) => r.chats.length),
    width,
    (high - (away ? 24 : 0)) / unit,
    8 / unit,
  );
  const cell = cellFor(
    px,
    window.devicePixelRatio || 1,
    rooms.map((r) => r.chats.length),
    high - (away ? 24 : 0),
  );
  return { size, cell };
}
