// A whole room as SVG: the wall with its sign and pieces, the floor, the furniture and the desks.
import type { RoomLook, Seat } from "../office-art";
import { INK, PAINT, PAPER, RED, WHITE, YELLOW } from "./palette";
import { Grid, dice, esc } from "./grid";
import { SIDE, TOP, column, pixelLayout } from "./layout";
import { spelled, widthOf, write } from "./letters";
import { WALL } from "./wall";
import { clock } from "./things";
import type { Thing } from "./things";
import { SIDES, wallBooks } from "./floor-more";
import { place } from "./place";

/** The room as an SVG, `W` cells wide and `cell` screen pixels a cell. `short`: the name where the sign has no room. */
export function pixelRoom(look: RoomLook & { short?: string }, seats: Seat[], W: number, cell: number): string {
  const paint = PAINT[look.colour],
    roll = dice(`${look.name}${look.kind}${look.colour}`),
    g = new Grid(),
    { at, sided, pitch, height: H } = pixelLayout(seats.length, W, look.kind === "board");
  const present = String(seats.filter((c) => c.state !== "idle" && c.state !== "done").length);
  // the wall: paper with a small pattern, a rail, a skirting board
  g.rect(0, 0, W, H, INK).rect(2, 2, W - 4, TOP - 2, paint.wall);
  const pattern = look.kind === "board" ? 0 : 1 + roll(3);
  if (pattern === 1) for (let x = 4 + roll(3); x < W - 2; x += 6) g.rect(x, 2, 1, TOP - 4, paint.light);
  else if (pattern === 2)
    for (let y = 4; y < TOP - 2; y += 5) for (let x = 4 + (y % 2) * 4; x < W - 3; x += 8) g.dot(x, y, paint.light);
  else if (pattern === 0)
    for (let x = 2; x < W - 2; x += 14) g.rect(x, 2, 1, TOP - 2, paint.dark).rect(x + 1, 2, 1, TOP - 2, paint.light);
  g.rect(2, TOP - 2, W - 4, 2, paint.dark).rect(2, TOP, W - 4, 1, INK);
  // the floor: boards of uneven lengths, or tiles
  const bottom = H - 2,
    tiled = look.kind === "server" || look.kind === "test";
  if (tiled) {
    g.rect(2, TOP + 1, W - 4, bottom - TOP - 1, "#8f8b84");
    for (let y = TOP + 1; y < bottom; y += 8)
      for (let x = 2; x < W - 2; x += 8)
        if (((x - 2) / 8 + (y - TOP - 1) / 8) % 2)
          g.rect(x, y, Math.min(8, W - 2 - x), Math.min(8, bottom - y), "#7f7b76");
  } else {
    const tones = ["#8a6a4b", "#866646", "#8f6f50", "#836345"];
    for (let y = TOP + 1, row = 0; y < bottom; y += 6, row++)
      for (let x = 2 - roll(40); x < W - 2;) {
        const w = 40 + roll(44),
          a = Math.max(2, x),
          b = Math.min(W - 2, x + w),
          h = Math.min(6, bottom - y);
        if (b > a) {
          g.rect(a, y, b - a, h, tones[roll(4)])
            .rect(a, y + h - 1, b - a, 1, "#775940")
            .rect(b - 1, y, 1, h, "#775940");
          if (h === 6 && b - a > 14 && !roll(3)) g.rect(a + 4 + roll(5), y + 2, 4, 1, "#795a3e");
        }
        x += w;
      }
  }
  // the carpet in the middle, with its border
  const cx = sided ? 2 + SIDE : 3,
    cw = W - cx * 2,
    cy = TOP + 12,
    ch = bottom - 3 - cy,
    gold = look.kind === "board";
  g.rect(cx, cy, cw, ch, paint.rugD)
    .rect(cx + 1, cy + 1, cw - 2, ch - 2, gold ? YELLOW : paint.dark)
    .rect(cx + 2, cy + 2, cw - 4, ch - 4, paint.rug);
  for (let i = 0; i < (cw * ch) / 190; i++) g.rect(cx + 4 + roll(cw - 10), cy + 4 + roll(ch - 8), 2, 1, paint.rugD);
  g.rect(2, TOP + 1, W - 4, 2, tiled ? "#6c6964" : "#64492f");
  // the sign, and beside it the number of those at work, on a slip of paper
  const fits = (n: string) =>
    spelled(n) &&
    widthOf(n) + widthOf(present) + 24 + (look.short && n !== look.short ? WALL[look.kind].w : 0) <= W - 4;
  let name = fits(look.name) || !look.short ? look.name : look.short,
    text = "";
  const own = spelled(name);
  if (own) {
    if (!fits(name)) {
      while (name.length > 1 && !fits(`${name}.`)) name = name.slice(0, -1);
      name = `${name.trim()}.`;
    }
  }
  const signW = own ? widthOf(name) + 8 : Math.min(W - 36, 8 + [...name].length * 8),
    slip = widthOf(present) + 6;
  g.rect(8, 2, 1, 2, INK)
    .rect(5 + signW - 5, 2, 1, 2, INK)
    .box(5, 4, signW, 13, look.kind === "board" ? "#7a4630" : "#6d4b35")
    .rect(6, 5, signW - 2, 1, look.kind === "board" ? "#b98d4d" : "#8c6548");
  if (own) write(g, 9, 8, name, WHITE);
  else text = `<text class="ox-text" x="9" y="14" font-size="8">${esc(name)}</text>`;
  g.rect(5 + signW + 2, 6, slip, 11, INK)
    .rect(5 + signW + 3, 7, slip - 2, 9, PAPER)
    .rect(5 + signW + 2 + (slip >> 1), 5, 1, 2, RED);
  write(g, 5 + signW + 5, 8, present, INK);
  // what hangs on the wall, in what's left of it
  const x = 5 + signW + slip + 3;
  const free = W - 5 - x,
    pieces = [WALL[look.kind], ...(look.kind === "general" ? [clock] : [])],
    wide = (list: Thing[]) => list.reduce((w, t) => w + t.w + 3, 0);
  let hung = pieces;
  while (hung.length && wide(hung) > free) hung = hung.slice(0, -1);
  if (!hung.length && clock.w + 3 <= free) hung = [clock];
  // (The room's own piece in the middle of what the books leave, all on one line.)
  const books = wide(hung) + wallBooks.w + 5 <= free;
  if (books) wallBooks.art(g, W - 5 - wallBooks.w, 4, roll);
  const span = free - (books ? wallBooks.w + 3 : 0),
    gap = (span - hung.reduce((w, t) => w + t.w, 0)) / (hung.length + 1);
  let hang = x + gap;
  for (const t of hung) {
    t.art(g, Math.round(hang), Math.round(10.5 - t.h / 2), roll);
    hang += t.w + gap;
  }
  // the ends of the board's tables (the tables themselves are drawn seat by seat)
  if (gold)
    for (const y of new Set(at.map((p) => p[1]))) {
      const xs = at.filter((p) => p[1] === y).map((p) => p[0]),
        off = Math.floor(14.5 - pitch / 2),
        end = xs[xs.length - 1] + off + Math.ceil(pitch) + 1;
      g.rect(xs[0] + off - 1, y + 11, end - xs[0] - off + 2, 12, INK);
    }
  // the furniture down both sides
  if (sided) {
    const [left, right] = SIDES[look.kind],
      shade = tiled ? "#6c6964" : "#64492f";
    column(g, 2, left, right, bottom, shade, roll);
    column(g, W - 2 - SIDE, right, left, bottom, shade, roll);
  }
  const ring = (() => {
    const c = new Grid();
    for (const [a, b, dx, dy] of [
      [-1, -2, 1, 1],
      [29, -2, -1, 1],
      [-1, 36, 1, -1],
      [29, 36, -1, -1],
    ])
      c.rect(dx > 0 ? a : a - 3, b, 4, 1, WHITE).rect(a, dy > 0 ? b : b - 3, 1, 4, WHITE);
    return c.out();
  })();
  const desks = at
    .map(([sx, sy], i) => {
      const c = seats[i],
        art = place(look.kind, paint, c, `${look.name}${i}`, pitch),
        where = `transform="translate(${sx} ${sy})"`;
      return c
        ? `<g ${where} class="of-desk" data-chat="${esc(c.id)}" tabindex="0" role="button" aria-haspopup="dialog" aria-label="${esc(c.label)}"><rect x="-1" y="-2" width="31" height="39" fill="transparent"/>${art}<g class="of-ring">${ring}</g></g>`
        : `<g ${where}>${art}</g>`;
    })
    .join("");
  return `<svg class="of-room ox-room" style="width:${W * cell}px" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">${g.out()}${text}${desks}</svg>`;
}
