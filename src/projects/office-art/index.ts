// The office's glowing pictures (the "neon" style, Office.tsx), as SVG text: a room with its wall, its furniture and its
// desks, and at each desk an employee seen from behind. Pixel art out of plain rectangles, so it's sharp at any size.
// One desk is drawn once and scaled; a room is laid out for the width it gets: fewer desks to a row and more rows in a
// narrow side bar, not everything smaller. The picture keeps its own night colours in every theme, like a photo.
//   types.ts     — a seat, a room's look, a colour's shades
//   colours.ts   — the rooms' colours, and how each employee looks
//   svg.ts       — the small SVG writers everything uses
//   screens.ts   — what a desk's screen shows
//   station.ts   — one desk with its employee
//   wall-kit.ts, wall.ts, wall-more.ts — what hangs on a room's wall, by its kind
//   pieces.ts    — the furniture down the sides
//   layout.ts    — how wide a room is and where its desks stand
//   room.ts      — a whole room as SVG
export type { Seat, SeatState, RoomLook } from "./types";
export { accentOf } from "./colours";
export { layout, SIZES, sizeFor, unitsFor } from "./layout";
export { roomSvg } from "./room";
