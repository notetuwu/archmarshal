// One place in a room: a desk with its monitor, the chair and the person at it, in two frames that alternate.
import type { Seat } from "../office-art";
import { GREY, GREY_D, INK, RED, WHITE, WOOD, WOOD_D, WOOD_L, YELLOW } from "./palette";
import type { Kind, Paint } from "./palette";
import { Grid, dice } from "./grid";
import { ATHEAD, CLOTHES, CLUTTER, HAIR, HAND, RAISED, SHOULDERS, SKINS, SLEEVE, darker, mirror } from "./people";
import { HEADS } from "./heads";
import { screen } from "./screen";

// ---- One place: 29 wide, 36 high; the monitor's middle is at 14 ----
const FRAME = (n: 1 | 2, inner: string, beat: string) => `<g class="ox-f${n}" style="${beat}">${inner}</g>`;
export function place(kind: Kind, paint: Paint, seat: Seat | undefined, at: string, pitch: number): string {
  const st = seat?.state,
    here = st === "working" || st === "waiting" || st === "error",
    roll = dice(seat?.id || at);
  const g = new Grid(),
    board = kind === "board",
    [top, topL, topD] = board ? ["#7a4630", "#965a3c", "#593021"] : [WOOD, WOOD_L, WOOD_D];
  // the desk, lit from the left; the board's is one long table
  const x0 = board ? Math.floor(14.5 - pitch / 2) : 0,
    w = board ? Math.ceil(pitch) + 1 : 29;
  g.rect(2, 28, 25, 2, paint.rugD);
  g.rect(2, 22, 3, 7, INK).rect(3, 22, 1, 6, topD).rect(24, 22, 3, 7, INK).rect(25, 22, 1, 6, topD);
  g.rect(x0, 11, w, 12, INK)
    .rect(x0 + (board ? 0 : 1), 12, w - (board ? 0 : 2), 7, top)
    .rect(x0 + (board ? 0 : 1), 12, w - (board ? 0 : 2), 1, topL)
    .rect(x0 + (board ? 0 : 1), 19, w - (board ? 0 : 2), 3, topD);
  g.rect(2 + roll(5), 15, 4, 1, topD).rect(19 + roll(4), 17, 5, 1, topD);
  // what this one keeps there
  if (seat) {
    const a = roll(CLUTTER.length),
      b = (a + 1 + roll(CLUTTER.length - 1)) % CLUTTER.length,
      many = roll(4);
    for (const [i, c] of [a, b].entries()) {
      if (many === 0 && i) continue;
      const it = CLUTTER[c];
      g.map(i ? 22 + roll(2) : 1 + roll(2), 17 - it.rows.length + roll(2), it.rows, it.pal);
    }
  }
  // the monitor
  const lit = here || st === "done",
    glass =
      st === "error"
        ? "#7e3a35"
        : st === "waiting"
          ? "#8a6a34"
          : st === "done"
            ? "#4b6b48"
            : lit
              ? "#34444c"
              : "#2f2d34";
  const frame = roll(3) ? GREY_D : "#cfc6b0";
  g.box(6, 0, 17, 12, frame).rect(8, 2, 13, 8, glass).rect(12, 12, 5, 1, INK);
  if (!lit) g.rect(9, 3, 2, 1, "#45424b").dot(9, 4, "#45424b");
  let s = "",
    late = "";
  const beat = `animation-duration:${(5 + roll(5)) / 10}s;animation-delay:-${roll(10) / 10}s`,
    slow = `animation-duration:${14 + roll(16)}00ms;animation-delay:-${roll(20)}00ms`;
  if (st === "done") g.map(10, 3, ["......w", ".....ww", "w...ww.", "ww.ww..", ".www...", "..w...."], { w: WHITE });
  else if (st === "error") g.map(11, 3, ["w...w", ".w.w.", "..w..", ".w.w.", "w...w"], { w: WHITE });
  else if (st === "waiting") g.rect(10, 4, 9, 1, WHITE).rect(10, 6, 6, 1, WHITE).rect(10, 8, 3, 1, YELLOW);
  else if (lit) {
    const a = new Grid(),
      b = new Grid();
    screen(kind, a, b, roll);
    s += g.out() + FRAME(1, a.out(), slow) + FRAME(2, b.out(), slow);
  }
  if (!s) s = g.out();
  // the chair, and who's on it
  const c = new Grid(),
    seatC = board ? "#7b3a35" : ["#5b5a63", "#6e5a4a", paint.cloth, "#4d5a66"][roll(4)],
    seatD = board ? "#5e2b29" : INK,
    cx = 14;
  if (!here) {
    // (Nobody in: pushed up, or left turned, as they went.)
    const off = seat ? roll(5) - 2 : 0;
    c.rect(cx - 5 + off, 34, 11, 1, INK)
      .dot(cx - 5 + off, 35, INK)
      .dot(cx + 5 + off, 35, INK)
      .rect(cx + off, 31, 1, 3, INK)
      .box(cx - 6 + off, 22, 13, 9, seatC)
      .rect(cx - 4 + off, 23, 9, 1, board ? "#95504a" : GREY)
      .rect(cx - 5 + off, 29, 11, 1, seatD);
    if (board)
      c.dot(cx - 3 + off, 26, YELLOW)
        .dot(cx + off, 26, YELLOW)
        .dot(cx + 3 + off, 26, YELLOW);
    return s + c.out();
  }
  // (Nobody wears the colour of their carpet: they would fade into it.)
  const wear = CLOTHES.filter((x) => x !== paint.like);
  const hair = HAIR[roll(HAIR.length)],
    skin = SKINS[roll(SKINS.length)],
    cloth = board ? ["#39424f", "#4a3d45", "#5a5348", "#2f3a3a"][roll(4)] : wear[roll(wear.length)],
    clothD = darker[cloth] || INK,
    cap = CLOTHES[roll(CLOTHES.length)];
  const head = HEADS[board ? [0, 1, 2, 4, 5, 3][roll(6)] : roll(HEADS.length)];
  const pal = { o: INK, H: hair[0], h: hair[1], d: hair[2], s: skin[0], e: skin[1], c: cap, k: darker[cap], W: WHITE },
    body = { o: INK, c: cloth, k: clothD };
  // (Those at work: the elbows go up and down in turn, the head a little with them.)
  const back = { ...body, s: skin[0] },
    heads = new Grid().map(9, 10, head, pal);
  c.map(6, 17, SHOULDERS, back);
  if (st === "error") s += c.map(5, 13, ATHEAD, back).map(19, 13, mirror(ATHEAD), back).out() + heads.out();
  else if (st === "waiting")
    s += c.map(6, 17, SLEEVE, back).map(6, 15, HAND, back).map(18, 11, RAISED, back).out() + heads.out();
  else {
    // (The hands go up and down in turn, over the sleeves, which stay.)
    const hands = (left: number, right: number) =>
      new Grid()
        .map(6, 15 - left, HAND, back)
        .map(19, 15 - right, mirror(HAND), back)
        .out();
    s +=
      c.map(6, 17, SLEEVE, back).map(19, 17, mirror(SLEEVE), back).out() +
      FRAME(1, hands(1, 0), beat) +
      FRAME(2, hands(0, 1), beat) +
      heads.out();
  }
  // the chair's back, in front of them
  const b = new Grid();
  b.rect(cx - 5, 35, 11, 1, INK)
    .dot(cx - 5, 36, INK)
    .dot(cx + 5, 36, INK)
    .rect(cx, 33, 1, 2, INK)
    .box(cx - 6, 23, 13, 10, seatC)
    .rect(cx - 4, 24, 9, 1, board ? "#95504a" : GREY)
    .rect(cx - 5, 31, 11, 1, seatD);
  if (board)
    b.dot(cx - 3, 28, YELLOW)
      .dot(cx, 28, YELLOW)
      .dot(cx + 3, 28, YELLOW);
  s += b.out();
  if (st === "waiting" || st === "error") {
    const t = new Grid(),
      c2 = st === "waiting" ? INK : RED;
    t.box(24, -5, 10, 11, WHITE)
      .map(25, 5, ["wwo", "wo.", "o.."], { w: WHITE, o: INK })
      .map(
        27,
        -3,
        st === "waiting"
          ? ["XXX.", "...X", ".XX.", ".X..", "....", ".X.."]
          : [".XX", ".XX", ".XX", ".XX", "...", ".XX"],
        { X: c2 },
      );
    late = `<g class="ox-hop" style="${slow}">${t.out()}</g>`;
  }
  return s + late;
}
