// A project's office (its tab in the code view's side bar, src/projects/Office.tsx): its chats as people at their
// desks. The chats the person started themselves are its board, at the top; the ones other chats started are the agents,
// below. Those share one open office (the page calls it the sweatshop), until the person divides it into rooms of their own:
// each with a name, a look (what hangs on its walls and stands in it), a colour, and the words that say which chats
// sit there. Kept with the project (Project.office); the rooms can be suggested by a model (server/office.ts).

/** What a room looks like: its wall, its furniture, what's on its screens (src/projects/office-art.ts draws them). */
export const ROOM_KINDS = [
  "general",
  "code",
  "design",
  "writing",
  "data",
  "test",
  "server",
  "mail",
  "maps",
  "sound",
] as const;
export const ROOM_COLOURS = ["green", "violet", "blue", "amber", "rose", "teal", "lime", "slate"] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];
export type RoomColour = (typeof ROOM_COLOURS)[number];

export interface OfficeRoom {
  id: string;
  name: string;
  kind: RoomKind;
  colour: RoomColour;
  /** A chat whose title has one of these sits here ("wallpaper", "css", "left bar"). */
  words: string[];
}
export interface ProjectOffice {
  /** How it's drawn: "neon", with the glow (office-art.ts). Unset: pixel art (office-pixel.ts). */
  style?: "neon";
  /** The person's rooms. None: one open office for everyone. */
  rooms: OfficeRoom[];
  /** The look of the open office (everyone no room is for). */
  open?: { kind: RoomKind; colour: RoomColour };
  /** Chats the person gave a room themselves, by chat ("": the open office), whatever their titles say. */
  seats?: Record<string, string>;
}

export const MAX_ROOMS = 8;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const one = <T extends string>(all: readonly T[], v: unknown, or: T): T => (all.includes(v as T) ? (v as T) : or);

/** An office as it may be kept, from whatever was sent (the page, a model's answer): unknown looks become plain ones,
 *  rooms without a name are left out, and so are seats in rooms that aren't there or of chats that aren't (`chats`). */
export function officeOf(b: any, chats: string[] = []): ProjectOffice {
  const rooms: OfficeRoom[] = [],
    ids = new Set<string>();
  for (const r of Array.isArray(b?.rooms) ? b.rooms.slice(0, MAX_ROOMS) : []) {
    const name = text(r?.name, 24);
    if (!name) continue;
    let id = /^[\w-]{1,24}$/.test(String(r.id ?? "")) ? String(r.id) : `r${rooms.length + 1}`;
    for (let n = 2; ids.has(id); n++) id = `r${rooms.length + n}`;
    ids.add(id);
    const words = [
      ...new Set(
        (Array.isArray(r.words) ? r.words : []).map((w: unknown) => text(w, 40).toLowerCase()).filter(Boolean),
      ),
    ].slice(0, 30) as string[];
    rooms.push({
      id,
      name,
      kind: one(ROOM_KINDS, r.kind, "general"),
      colour: one(ROOM_COLOURS, r.colour, ROOM_COLOURS[rooms.length % ROOM_COLOURS.length]),
      words,
    });
  }
  const known = new Set(chats);
  const seats = Object.fromEntries(
    Object.entries(b?.seats && typeof b.seats === "object" ? b.seats : {}).filter(
      ([c, r]) => known.has(c) && (r === "" || ids.has(String(r))),
    ),
  ) as Record<string, string>;
  return {
    ...(b?.style === "neon" ? { style: "neon" as const } : {}),
    rooms,
    ...(b?.open && typeof b.open === "object"
      ? { open: { kind: one(ROOM_KINDS, b.open.kind, "general"), colour: one(ROOM_COLOURS, b.open.colour, "slate") } }
      : {}),
    ...(rooms.length && Object.keys(seats).length ? { seats } : {}),
  };
}

/** The room a title belongs to: the one most of whose words it has (the first of equals), or "" for none. A word of
 *  four letters or more also counts as the start of one ("test" in "tests"). */
export function roomFor(title: string, rooms: OfficeRoom[]): string {
  const parts = title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
    whole = ` ${parts.join(" ")} `;
  let best = "",
    most = 0;
  for (const r of rooms) {
    const n = r.words.filter((w) => {
      const want = w
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .join(" ");
      return !!want && (whole.includes(` ${want} `) || (want.length >= 4 && whole.includes(` ${want}`)));
    }).length;
    if (n > most) {
      most = n;
      best = r.id;
    }
  }
  return best;
}

/** Whether a chat is on the board: the person started it, not another chat. (`startedBy` of the chat itself: a run has
 *  one too, for whoever only sent it a message.) */
export const onBoard = (chat: { startedBy?: string }) => !chat.startedBy;

/** Where an agent sits: the room the person gave it, else the one its title belongs to, else the one of the chat that
 *  started it, else the open office (""). */
export function seatOf(
  chat: { id: string; title: string; startedBy?: string },
  office: ProjectOffice,
  byId: Map<string, { id: string; title: string; startedBy?: string }>,
): string {
  let at: typeof chat | undefined = chat;
  for (let i = 0; i < 8 && at; i++) {
    const given = office.seats?.[at.id];
    if (given !== undefined && (given === "" || office.rooms.some((r) => r.id === given))) return given;
    const room = roomFor(at.title, office.rooms);
    if (room) return room;
    at = at.startedBy ? byId.get(at.startedBy) : undefined;
  }
  return "";
}
