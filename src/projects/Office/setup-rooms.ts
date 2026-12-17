// What the office's setup dialog (OfficeSetup.tsx) works with: the texts' keys of the room kinds and colours, a room
// as it's being edited, and how many agents each room would have as the fields stand.
import {
  onBoard,
  seatOf,
  type OfficeRoom,
  type ProjectOffice,
  type RoomColour,
  type RoomKind,
} from "../../../shared/office";
import type { PChat } from "./types";

export const KINDS: Record<RoomKind, string> = {
  general: "office.kind.general",
  code: "office.kind.code",
  design: "office.kind.design",
  writing: "office.kind.writing",
  data: "office.kind.data",
  test: "office.kind.test",
  server: "office.kind.server",
  mail: "office.kind.mail",
  maps: "office.kind.maps",
  sound: "office.kind.sound",
};
export const COLOURS: Record<RoomColour, string> = {
  green: "office.colour.green",
  violet: "office.colour.violet",
  blue: "office.colour.blue",
  amber: "office.colour.amber",
  rose: "office.colour.rose",
  teal: "office.colour.teal",
  lime: "office.colour.lime",
  slate: "office.colour.slate",
};
export interface Draft {
  id: string;
  name: string;
  kind: RoomKind;
  colour: RoomColour;
  words: string;
}
export const draftOf = (r: OfficeRoom): Draft => ({ ...r, words: r.words.join(", ") });

/** The rooms as they're kept: the named ones, their words split at commas. */
export const wholeRooms = (rooms: Draft[]): OfficeRoom[] =>
  rooms
    .filter((r) => r.name.trim())
    .map((r) => ({
      ...r,
      name: r.name.trim(),
      words: r.words
        .split(/[,;\n]/)
        .map((w) => w.trim())
        .filter(Boolean),
    }));

/** How many agents each room would have (by its id; "": the open office), with these rooms. */
export function roomCounts(chats: PChat[], rooms: OfficeRoom[], seats: ProjectOffice["seats"]) {
  // How many agents each room would have, as it stands in the fields.
  const trial: ProjectOffice = {
    rooms: rooms.map((r) => ({ ...r, words: r.words.map((w) => w.toLowerCase()) })),
    seats,
  };
  const byId = new Map(chats.map((c) => [c.id, c])),
    counts = new Map<string, number>();
  for (const c of chats)
    if (!onBoard(c)) {
      const at = seatOf(c, trial, byId);
      counts.set(at, (counts.get(at) || 0) + 1);
    }
  return counts;
}
