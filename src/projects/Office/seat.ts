// Who sits where in the office: the board first (the chats the person started), then the person's rooms, then the
// open office; everyone keeps their desk, a newcomer takes the next one, and an idle chat keeps its desk a while.
import { onBoard, seatOf, type ProjectOffice } from "../../../shared/office";
import { sizeFor, type RoomLook, type SeatState } from "../office-art";
import { cellFor } from "../office-pixel";
import { AT_LEAST, AT_MOST, BOARD, RECENT, type PChat } from "./types";

/** A room as it's drawn: its look, and the chats at its desks in their order. */
export interface SeatedRoom {
  id: string;
  look: RoomLook & { short?: string };
  chats: PChat[];
}

/** The rooms with their people, and how many are away (idle too long to keep a desk). `desks`: who sat where, by room,
 *  brought up to date here. `names`: the board's name, short and long, and the open office's, with rooms and without. */
export function seatRooms({
  chats,
  byId,
  kept,
  stateOf,
  desks,
  width,
  neon,
  names,
}: {
  chats: PChat[];
  byId: Map<string, PChat>;
  kept: ProjectOffice;
  stateOf: (c: PChat) => SeatState;
  desks: Map<string, string[]>;
  width: number;
  neon: boolean;
  names: { board: string; boardLong: string; others: string; sweatshop: string };
}): { rooms: SeatedRoom[]; away: number } {
  const now = Date.now();
  const seated = new Map<string, PChat[]>([
    ...kept.rooms.map((r) => [r.id, []] as [string, PChat[]]),
    ["", []],
    [BOARD, []],
  ]);
  for (const c of chats) seated.get(onBoard(c) ? BOARD : seatOf(c, kept, byId))!.push(c);
  let away = 0;
  // (The board has a seat for every chat the person started, idle or not. An agents' room keeps its idle ones a while.)
  const people = (room: string): PChat[] => {
    const all = seated.get(room)!,
      busy = all.filter((c) => stateOf(c) !== "idle"),
      top = room === BOARD;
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
