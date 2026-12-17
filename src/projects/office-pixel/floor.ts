// What stands on a room's floor: plants, drawers, shelves, cabinets, easels and samples.
import { bookRow } from "./things";
import type { Thing } from "./things";
import {
  BLUE,
  DARK,
  GREEN,
  GREY,
  GREY_D,
  GREY_L,
  INK,
  LEAF,
  LEAF2,
  POT,
  RED,
  SKY,
  WHITE,
  WOOD,
  WOOD_D,
  WOOD_L,
  YELLOW,
} from "./palette";

// ---- What stands on the floor: 16 wide and 22 high at most, so that a plant fits under it beside one row of desks ----
export const plant: Thing = {
  w: 14,
  h: 17,
  art: (g, x, y) => {
    g.map(
      x,
      y,
      [
        "......l.......",
        ".....lLl..l...",
        "..l..lLl.lLl..",
        ".lLl.lLlLLl...",
        "..lLLlLLLl.l..",
        "l..LLLLLl.lLl.",
        "lLl.LLLLLLLl..",
        ".lLLlLLLLLl...",
        "...LLLLLLL....",
      ],
      { l: LEAF2, L: LEAF },
    )
      .rect(x + 2, y + 9, 10, 4, INK)
      .rect(x + 3, y + 10, 8, 2, "#c97f55")
      .rect(x + 3, y + 12, 8, 5, INK)
      .rect(x + 4, y + 13, 6, 3, POT)
      .rect(x + 8, y + 13, 2, 3, "#8c4d30");
  },
};
export const drawers: Thing = {
  w: 13,
  h: 20,
  art: (g, x, y) => {
    g.rect(x, y + 1, 13, 19, INK);
    for (let i = 0; i < 3; i++)
      g.rect(x + 1, y + 2 + i * 6, 11, 5, GREY)
        .rect(x + 1, y + 2 + i * 6, 11, 1, GREY_L)
        .rect(x + 5, y + 4 + i * 6, 3, 1, INK);
  },
};
export const shelf: Thing = {
  w: 15,
  h: 21,
  art: (g, x, y, roll) => {
    g.rect(x, y, 15, 21, INK)
      .rect(x + 1, y + 1, 13, 19, "#4b3327")
      .rect(x + 1, y + 1, 13, 1, WOOD_L);
    for (let i = 0; i < 2; i++) {
      bookRow(g, x + 2, y + 3 + i * 9, 11, 7, roll);
      g.rect(x + 1, y + 10 + i * 9, 13, 1, WOOD);
    }
  },
};
export const cabinet: Thing = {
  w: 14,
  h: 22,
  art: (g, x, y, roll) => {
    g.rect(x, y, 14, 22, INK)
      .rect(x + 1, y + 1, 12, 20, DARK)
      .rect(x + 1, y + 1, 12, 1, GREY_D);
    for (let i = 0; i < 4; i++)
      g.rect(x + 2, y + 3 + i * 4, 10, 3, "#55535d")
        .rect(x + 3, y + 4 + i * 4, 4, 1, INK)
        .dot(x + 9, y + 4 + i * 4, roll(4) ? "#93b07e" : YELLOW)
        .dot(x + 11, y + 4 + i * 4, roll(3) ? "#93b07e" : RED);
  },
};
export const easel: Thing = {
  w: 16,
  h: 22,
  art: (g, x, y) => {
    g.rect(x + 7, y, 2, 3, WOOD)
      .rect(x + 2, y + 15, 2, 7, WOOD_D)
      .rect(x + 12, y + 15, 2, 7, WOOD_D)
      .rect(x, y + 2, 16, 12, INK)
      .rect(x + 1, y + 3, 14, 10, "#b98d4d")
      .rect(x + 2, y + 4, 12, 8, SKY)
      .rect(x + 2, y + 9, 12, 3, "#7f8f62")
      .map(x + 3, y + 6, ["...k......", "..kkk..k..", ".kkkkkkkk."], { k: "#8a7b86" })
      .rect(x + 10, y + 5, 2, 2, YELLOW)
      .rect(x, y + 14, 16, 1, WOOD_L);
  },
};
export const samples: Thing = {
  w: 13,
  h: 20,
  art: (g, x, y) => {
    g.rect(x, y, 13, 20, INK)
      .rect(x + 1, y + 1, 11, 18, WOOD)
      .rect(x + 1, y + 1, 11, 1, WOOD_L);
    for (const [i, c] of ["#d8a06f", "#8b6a8e", YELLOW, RED, BLUE, GREEN, WHITE, DARK].entries())
      g.rect(x + 2 + (i % 2) * 5, y + 3 + (i >> 1) * 4, 4, 3, c);
  },
};
