// The office's usual pictures (Office.tsx): pixel art on one grid. Everything is drawn into a small grid of cells and
// shown at a whole number of screen pixels a cell, so no pixel is bigger than another: flat colours from a short,
// muted palette, a dark outline, light from the upper left, no glow, no gradients, no see-through. What makes it a
// place is that nothing is a copy: people differ in hair, clothes and what's on their desks (the same each time). A room
// is arranged as in the other style, the one with the glow (office-art/): the desks evenly on a carpet in the middle,
// furniture down both sides with a plant in each corner, and on the wall the sign, the room's own piece, the books.
//   palette.ts, grid.ts, letters.ts — the colours, the grid drawn into, the signs' lettering
//   heads.ts, people.ts, place.ts, screen.ts — the people and their desks
//   things.ts, wall.ts, wall-more.ts, floor.ts, floor-more.ts — what hangs on the walls and stands on the floor
//   layout.ts, room.ts — how big a room is, where its seats are, and the whole room
export { cellFor, paintOf, pixelLayout } from "./layout";
export { pixelRoom } from "./room";
