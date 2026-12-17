// What hangs on a room's wall, by its kind (general, code, design, writing, data, tests).
import { BLUE, GREEN, GREY, GREY_D, INK, PAPER, RED, SKY, WHITE, WOOD, WOOD_L, YELLOW } from "./palette";
import type { Kind } from "./palette";
import { bookRow, windowOf } from "./things";
import type { Thing } from "./things";
import { WALL_MORE } from "./wall-more";

export const WALL: Record<Kind, Thing> = {
  general: windowOf,
  code: {
    w: 28,
    h: 15,
    art: (g, x, y) => {
      g.rect(x, y, 28, 14, INK)
        .rect(x + 1, y + 1, 26, 12, WHITE)
        .rect(x + 3, y + 3, 6, 3, BLUE)
        .rect(x + 12, y + 7, 6, 3, RED)
        .rect(x + 19, y + 2, 5, 3, GREEN)
        .rect(x + 5, y + 6, 1, 3, INK)
        .rect(x + 5, y + 8, 7, 1, INK)
        .rect(x + 15, y + 3, 4, 1, INK)
        .rect(x + 15, y + 4, 1, 3, INK)
        .rect(x + 20, y + 10, 5, 1, GREY)
        .rect(x + 3, y + 11, 6, 1, GREY)
        .rect(x + 18, y + 14, 6, 1, GREY_D);
    },
  },
  design: {
    w: 28,
    h: 14,
    art: (g, x, y) => {
      g.rect(x, y, 16, 14, INK)
        .rect(x + 1, y + 1, 14, 12, "#b98d4d")
        .rect(x + 2, y + 2, 12, 10, SKY)
        .rect(x + 2, y + 9, 12, 3, "#7f8f62")
        .map(x + 2, y + 5, ["...kk.......", "..kkkk..kk..", ".kkkkkkkkkk.", "kkkkkkkkkkkk"], { k: "#8a7b86" })
        .rect(x + 10, y + 3, 2, 2, YELLOW)
        .rect(x + 19, y, 9, 14, INK)
        .rect(x + 20, y + 1, 7, 12, WHITE)
        .rect(x + 21, y + 3, 4, 4, BLUE)
        .rect(x + 23, y + 6, 3, 5, RED);
    },
  },
  writing: {
    w: 28,
    h: 16,
    art: (g, x, y, roll) => {
      g.rect(x, y, 28, 16, INK)
        .rect(x + 1, y + 1, 26, 6, "#4b3327")
        .rect(x + 1, y + 9, 26, 6, "#4b3327")
        .rect(x + 1, y + 7, 26, 1, WOOD_L);
      bookRow(g, x + 1, y + 1, 26, 6, roll);
      bookRow(g, x + 1, y + 9, 26, 6, roll);
    },
  },
  data: {
    w: 28,
    h: 15,
    art: (g, x, y) => {
      g.rect(x, y, 28, 14, INK)
        .rect(x + 1, y + 1, 26, 12, PAPER)
        .rect(x + 3, y + 2, 1, 10, INK)
        .rect(x + 3, y + 11, 13, 1, INK);
      [3, 5, 4, 7].forEach((h, i) => g.rect(x + 5 + i * 3, y + 11 - h, 2, h, i === 3 ? RED : BLUE));
      g.map(x + 18, y + 3, [".rrb..", "rrrbb.", "rrrbbb", "yyybbb", "yyybb.", ".yyb.."], {
        r: RED,
        b: BLUE,
        y: YELLOW,
      }).rect(x + 18, y + 11, 7, 1, GREY);
    },
  },
  test: {
    w: 28,
    h: 16,
    art: (g, x, y) => {
      g.rect(x, y + 13, 28, 2, WOOD)
        .rect(x, y + 15, 28, 1, INK)
        .rect(x, y + 12, 28, 1, INK);
      for (const [i, c] of [RED, GREEN, BLUE, YELLOW].entries())
        g.map(
          x + 1 + i * 7,
          y + 4 + (i % 2),
          i % 2
            ? [".ooo.", ".owo.", ".owo.", ".oco.", ".oco.", ".oco.", ".ooo."]
            : ["..oo..", "..wo..", "..wo..", ".owco.", ".occo.", "occcco", "occcco", "oooooo"],
          { o: INK, w: WHITE, c },
        );
    },
  },
  ...WALL_MORE,
};
