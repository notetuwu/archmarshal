// More of what stands on the floor (amps, globes, the post, cups, side tables), which pieces each kind of room has at
// its sides, and the books at the wall's right end.
import { bookRow } from "./things";
import type { Thing } from "./things";
import { DARK, GREY_D, INK, RED, WHITE, WOOD, WOOD_D, WOOD_L, YELLOW } from "./palette";
import type { Kind } from "./palette";
import { cabinet, drawers, easel, plant, samples, shelf } from "./floor";

const amp: Thing = {
  w: 14,
  h: 21,
  art: (g, x, y) => {
    g.rect(x, y, 14, 21, INK)
      .rect(x + 1, y + 1, 12, 19, DARK)
      .rect(x + 1, y + 1, 12, 1, GREY_D);
    for (const [cy, r] of [
      [6, 3],
      [14, 4],
    ] as const)
      g.rect(x + 7 - r, y + cy - r + 1, r * 2, r * 2 - 2, INK)
        .rect(x + 8 - r, y + cy - r, r * 2 - 2, r * 2, INK)
        .rect(x + 8 - r, y + cy - r + 1, r * 2 - 2, r * 2 - 2, "#b98d4d")
        .rect(x + 6, y + cy - 1, 2, 2, INK);
  },
};
const globe: Thing = {
  w: 13,
  h: 19,
  art: (g, x, y) => {
    g.map(
      x,
      y,
      [
        "....ooooo....",
        "..oobbbbboo..",
        ".obbggbbbbbo.",
        ".obgggbbggbo.",
        "obbggbbbgggbo",
        "obbbgbbbbggbo",
        "obbbbggbbbgbo",
        "obbbbgggbbbbo",
        ".obbbggbbbbo.",
        ".obbbgbbbbbo.",
        "..oobbbbboo..",
        "....ooooo....",
        ".....oyo.....",
        ".....oyo.....",
        ".....oyo.....",
        ".....oyo.....",
        "...ooyyyoo...",
        "..oyyyyyyyo..",
        "..ooooooooo..",
      ],
      { o: INK, b: "#6f93a0", g: "#8f9a62", y: WOOD },
    );
  },
};
const post: Thing = {
  w: 14,
  h: 21,
  art: (g, x, y) => {
    g.rect(x + 5, y + 12, 4, 9, INK)
      .rect(x + 6, y + 12, 2, 8, WOOD)
      .box(x, y, 14, 13, RED)
      .rect(x + 1, y + 1, 12, 2, "#cb6557")
      .rect(x + 3, y + 5, 8, 2, INK)
      .rect(x + 5, y + 3, 5, 3, WHITE)
      .rect(x + 4, y + 9, 6, 2, YELLOW);
  },
};
const cups: Thing = {
  w: 15,
  h: 22,
  art: (g, x, y) => {
    g.rect(x, y, 15, 22, INK)
      .rect(x + 1, y + 1, 13, 20, "#7a4630")
      .rect(x + 1, y + 1, 13, 1, "#965a3c")
      .rect(x + 2, y + 3, 11, 10, "#33231f")
      .map(
        x + 3,
        y + 4,
        ["..yyyyY..", ".yyyyyYy.", ".y.yyY.y.", "..yyyYy..", "...yyY...", "....y....", "...yyy...", "..kkkkk.."],
        { y: YELLOW, Y: "#f0d590", k: "#965a3c" },
      )
      .rect(x + 7, y + 14, 1, 7, INK)
      .dot(x + 5, y + 17, YELLOW)
      .dot(x + 9, y + 17, YELLOW);
  },
};
export const sideTable: Thing = {
  w: 14,
  h: 13,
  art: (g, x, y) => {
    g.map(x + 5, y, ["wwww.", "wrrwk", "wwwwk", ".ww.."], { w: WHITE, r: "#7a4630", k: WHITE })
      .rect(x, y + 4, 14, 5, INK)
      .rect(x + 1, y + 5, 12, 2, WOOD_L)
      .rect(x + 1, y + 7, 12, 1, WOOD_D)
      .rect(x + 1, y + 9, 2, 4, INK)
      .rect(x + 11, y + 9, 2, 4, INK);
  },
};
/** What stands at the left and at the right of the desks. */
export const SIDES: Record<Kind, [Thing, Thing]> = {
  general: [plant, drawers],
  code: [plant, cabinet],
  design: [easel, samples],
  writing: [shelf, drawers],
  data: [drawers, shelf],
  test: [cabinet, plant],
  server: [cabinet, cabinet],
  mail: [post, drawers],
  maps: [globe, shelf],
  sound: [amp, amp],
  board: [cups, globe],
};
/** The books at the wall's right end. */
export const wallBooks: Thing = {
  w: 24,
  h: 13,
  art: (g, x, y, roll) => {
    g.rect(x + 1, y, 22, 11, "#3a2b28");
    bookRow(g, x + 2, y + 2, 20, 9, roll);
    g.rect(x, y + 11, 24, 1, WOOD_L).rect(x, y + 12, 24, 1, INK);
  },
};
