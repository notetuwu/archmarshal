// How big a room's cells are on the screen, where its seats are, and the furniture columns at its sides.
import type { RoomColour } from "../../../shared/office";
import { PAINT } from "./palette";
import { Grid } from "./grid";
import type { Thing } from "./things";
import { plant } from "./floor";
import { sideTable } from "./floor-more";

// ---- A room ----
export const CELL = 31,
  ROW = 39,
  TOP = 22,
  SIDE = 18;
/** A room colour as this style paints it (the dots in the rooms' settings). */
export const paintOf = (c: RoomColour) => PAINT[c].wall;
/** How big a cell of the grid is on the screen, the same for all the rooms: 3 pixels where two desks fit between the
 *  furniture that way and rooms for so many chats each fit into `high`, else 2; always a whole number of the screen's
 *  own pixels. */
export function cellFor(px: number, ratio: number, counts: number[] = [], high = Infinity): number {
  const of = (n: number) => Math.max(1, Math.round(n * ratio)) / ratio,
    big = of(3),
    W = Math.floor(px / big);
  return W >= CELL * 2 + SIDE * 2 + 5 && counts.reduce((sum, n) => sum + pixelLayout(n, W).height * big + 8, 0) <= high
    ? big
    : of(2);
}

/** Where the seats are in a room `W` cells wide: evenly in the middle, `pitch` apart. `sided`: there's room for
 *  furniture at both sides (but in a very narrow place). A row is filled up with empty desks, but for the board
 *  (`exact`): that has a seat for each chat and no more, in the middle. */
export function pixelLayout(
  n: number,
  W: number,
  exact = false,
): { at: [number, number][]; sided: boolean; pitch: number; height: number } {
  const inner = W - 6,
    sided = inner - SIDE * 2 + 1 >= CELL * 2,
    area = sided ? inner - SIDE * 2 : inner;
  const cols = Math.max(1, Math.floor((area + 1) / CELL)),
    rows = Math.max(1, Math.ceil(n / cols)),
    pitch = area / cols,
    need = TOP + 1 + rows * ROW + 3;
  // (A room is never lower than its furniture: a lone row of desks then stands in the middle of the floor.)
  const height = sided ? Math.max(TOP + 50, need) : need,
    top = TOP + 1 + Math.floor((height - need) / 2),
    from = sided ? 3 + SIDE : 3;
  const places = exact ? Math.max(1, n) : cols * rows,
    inRow = (i: number) => Math.min(cols, places - Math.floor(i / cols) * cols);
  return {
    at: Array.from({ length: places }, (_, i): [number, number] => [
      Math.round(from + pitch * ((i % cols) + 0.5 + (cols - inRow(i)) / 2) - 14.5),
      top + Math.floor(i / cols) * ROW,
    ]),
    sided,
    pitch,
    height,
  };
}

/** A column of furniture: its piece at the top, a plant at the bottom; a long room has more between them (what stands
 *  across the room, a side table, the piece again), spread evenly. */
export function column(
  g: Grid,
  left: number,
  first: Thing,
  across: Thing,
  bottom: number,
  shade: string,
  roll: (n: number) => number,
) {
  const put = (t: Thing, y: number) => {
    const x = left + ((SIDE - t.w) >> 1);
    g.rect(x + 1, y + t.h, t.w - 1, 1, shade);
    t.art(g, x, y, roll);
  };
  const top = TOP + 4,
    end = bottom - 2 - plant.h,
    more = [across, sideTable, first, plant, sideTable],
    between: Thing[] = [];
  let room = end - top - first.h;
  for (let i = 0; room >= more[i % more.length].h + 14; i++) {
    between.push(more[i % more.length]);
    room -= more[i % more.length].h;
  }
  const gap = room / (between.length + 1);
  let y = top + first.h + gap;
  put(first, top);
  for (const t of between) {
    put(t, Math.round(y));
    y += t.h + gap;
  }
  put(plant, end);
}
