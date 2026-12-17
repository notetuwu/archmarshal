// A whole room as SVG: the wall, the furniture down both sides, the sign and the desks.
import type { Kind, RoomLook, Seat } from "./types";
import { books, cabinet, coffee, easel, globe, letterbox, palette, plant, rack, speaker, trophies } from "./pieces";
import type { Piece } from "./pieces";
import { each, esc, g, r, soft } from "./svg";
import { COLOURS } from "./colours";
import { layout } from "./layout";
import { WALL } from "./wall";
import { shelf } from "./wall-kit";
import { station } from "./station";

/** What stands at the left and at the right of the desks. */
const SIDES: Record<Kind, [Piece, Piece]> = {
  board: [trophies, globe],
  general: [plant, cabinet],
  code: [plant, rack],
  design: [easel, palette],
  writing: [books, cabinet],
  data: [cabinet, books],
  test: [rack, plant],
  server: [rack, rack],
  mail: [letterbox, cabinet],
  maps: [globe, books],
  sound: [speaker, speaker],
};
/** A column of furniture: its piece at the top and a plant at the bottom; a long room has more between them (what
 *  stands across the room, a small table, the piece again), spread evenly. */
function column(x: number, first: Piece, across: Piece, floor: number): string {
  const top = 50,
    end = floor - 5 - plant.h,
    more = [across, coffee, first, plant, coffee],
    between: Piece[] = [];
  let left = end - top - first.h - 8;
  for (let i = 0; left >= more[i % more.length].h + 22; i++) {
    between.push(more[i % more.length]);
    left -= more[i % more.length].h + 22;
  }
  const gap = between.length ? 22 + left / (between.length + 1) : 0;
  let o = first.h + top <= end + 4 ? g(x, top, 1, first.art) : "",
    y = top + first.h + gap;
  for (const piece of between) {
    o += g(x, Math.round(y), 1, piece.art);
    y += piece.h + gap;
  }
  return o + g(x, end, 1, plant.art);
}

/** The room as an SVG. `ids`: a prefix no other picture on the page has. `text`: how wide words are at a font size. */
export function roomSvg(
  look: RoomLook,
  seats: Seat[],
  W: number,
  size: number,
  ids: string,
  text: (words: string, size: number) => number,
): string {
  const d = COLOURS[look.colour],
    { at, s, height: H } = layout(seats.length, W, size, look.kind === "board"),
    floor = H - 9.5;
  const present = seats.filter((c) => c.state !== "idle" && c.state !== "done").length;
  const fade = (id: string, c: string, o: number) =>
    `<radialGradient id="${ids}-${id}"><stop stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  let o =
    `<defs><linearGradient id="${ids}-wall" x2="0" y2="1"><stop stop-color="${d.wall[0]}"/><stop offset="1" stop-color="${d.wall[1]}"/></linearGradient>` +
    `<linearGradient id="${ids}-shade" x2="0" y2="1"><stop stop-color="#050914" stop-opacity=".85"/><stop offset="1" stop-color="#050914" stop-opacity="0"/></linearGradient>` +
    fade("working", d.accent, 0.34) +
    fade("waiting", "#ffc14d", 0.34) +
    fade("error", "#ff6b6b", 0.34) +
    fade("lamp", d.accent, 0.32) +
    `<clipPath id="${ids}-in"><rect x="6" y="4" width="${W - 12}" height="${floor - 3.5}"/></clipPath></defs>`;
  o += r(0, 4, W, H - 4, "#111a27") + `<g clip-path="url(#${ids}-in)">`;
  // the floor's planks, the rug
  for (let row = 0, y = 43; y < floor; row++, y += 14.4) {
    o += r(6, y, W - 12, 14.6, d.floor[row % 3]);
    for (let k = 0; k < 5; k++) {
      const x = 6 + ((k * 87 + row * 53) % W);
      o += r(x, y, 40, 14.4, d.floor[(row + k + 1) % 3], 'opacity=".6"') + r(x, y, 1, 14.4, d.seam);
    }
    o += r(6, y, W - 12, 1, d.seam);
  }
  const rugH = floor - 93.5;
  o +=
    r(46, 69, W - 91, rugH + 7, "#080c18", 'opacity=".3"') +
    r(50, 72, W - 99, rugH, d.rugLine) +
    r(51.2, 73.2, W - 101.4, rugH - 2.4, d.rug) +
    each(Math.floor((rugH - 8) / 14.4), (i) => r(51.2, 87 + i * 14.4, W - 101.4, 0.8, d.seam, 'opacity=".35"'));
  // the wall at the back; the name plate takes what its name needs, and what hangs on the wall shares the rest
  o +=
    r(6, 4, W - 12, 39, `url(#${ids}-wall)`) +
    soft([0.22, 0.78].map((x) => `<ellipse cx="${W * x}" cy="4" rx="80" ry="30" fill="url(#${ids}-lamp)"/>`).join(""));
  const boxW = Math.max(26, text(String(present), 19) + 15),
    most = W - 50 - boxW;
  let name = look.name;
  if (text(name, 19) > most) {
    while (name.length > 1 && text(`${name}…`, 19) > most) name = name.slice(0, -1);
    name = `${name.trimEnd()}…`;
  }
  const plate = Math.max(76, text(name, 19) + boxW + 24),
    from = 11 + plate + 9,
    free = W - 14 - from;
  if (free >= 142 + 88) o += g(from, 9, 1, WALL[look.kind](d)) + g(W - 95.5, 12, 1, shelf);
  else if (free >= 78) {
    const k = Math.min(1, free / 142);
    o += g(from + (free - 142 * k) / 2, 9 + 15.5 * (1 - k), k, WALL[look.kind](d));
  }
  const [left, right] = SIDES[look.kind];
  o +=
    r(6, 42, W - 12, 1.2, d.accent, 'opacity=".6"') +
    r(6, 43.2, W - 12, 13, `url(#${ids}-shade)`) +
    column(9, left, right, floor) +
    column(W - 45, right, left, floor) +
    `</g>`;
  // the frame, the name plate
  const mark = Math.round(W * 0.165),
    foot = Math.round(W * 0.13);
  o +=
    r(0, 1, W, 3, "#5a687d") +
    r(0, 4, W, 1, "#2b3749") +
    r(W * 0.136, 1, mark, 3, d.accent) +
    r(W * 0.864 - mark, 1, mark, 3, d.accent) +
    r(0, 5, 2.5, floor - 4, "#0d1420") +
    r(2.5, 5, 3.5, floor - 4, "#3e4d62") +
    r(W - 6, 5, 3.5, floor - 4, "#3e4d62") +
    r(W - 2.5, 5, 2.5, floor - 4, "#0d1420") +
    r(0, floor, W, 8.5, "#2a374a") +
    r(0, floor, W, 2.5, "#4b596e") +
    r(13, floor, foot, 1.8, d.accent) +
    r(W - 13 - foot, floor, foot, 1.8, d.accent) +
    r(0, H - 1.5, W, 1.5, "#070b14");
  o +=
    r(15, 7, plate - 4, 33, "#050b18") +
    r(11, 7, 4, 33, d.accent) +
    r(7.5 + plate - boxW, 10.5, boxW, 26, d.box) +
    `<text x="21" y="30.3" font-size="19">${esc(name)}</text><text x="${7.5 + plate - boxW / 2}" y="30.3" font-size="19" text-anchor="middle">${present}</text>`;
  // the board's long tables, one to a row of seats
  if (look.kind === "board")
    for (const y of new Set(at.map((a) => a[1]))) {
      const xs = at.filter((a) => a[1] === y).map((a) => a[0]),
        x = xs[0] - 46 * s,
        w = xs[xs.length - 1] - xs[0] + 92 * s,
        t = (dy: number, h: number, c: string, inset = 0) => r(x + inset, y + dy * s, w - inset * 2, h * s, c);
      o +=
        soft(`<ellipse cx="${W / 2}" cy="${y + 78 * s}" rx="${w / 2}" ry="${12 * s}" fill="#070b16" opacity=".35"/>`) +
        t(61, 11, "#140b0c", 3) +
        r(x + 8 * s, y + 70 * s, 12 * s, 12 * s, "#140b0c") +
        r(x + w - 20 * s, y + 70 * s, 12 * s, 12 * s, "#140b0c") +
        t(23, 35, d.desk[0]) +
        t(23, 3, d.desk[1]) +
        t(54, 3.5, d.desk[1]) +
        t(57.5, 4.5, d.desk[2]) +
        t(60.5, 1.5, "#c29a52");
    }
  // the desks, the back row first
  o += at
    .map(([x, y], i) => {
      const c = seats[i],
        art = station(look.kind, d, c, ids);
      if (!c) return g(x, y, s, art);
      return g(
        x,
        y,
        s,
        `${r(-48, -4, 96, 108, "transparent")}${art}<g class="of-ring" fill="none" stroke="#fff" stroke-width="${(2 / Math.sqrt(s)).toFixed(2)}"><path d="M-48 4V-5H-39M39 -5H48V4M48 95V104H39M-39 104H-48V95"/></g>`,
        `class="of-desk" data-chat="${esc(c.id)}" tabindex="0" role="button" aria-haspopup="dialog" aria-label="${esc(c.label)}"`,
      );
    })
    .join("");
  return `<svg class="of-room" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">${o}</svg>`;
}
