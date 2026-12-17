// What hangs on the wall of the other kinds of room: server, mail, maps, sound and the board room.
import { BLUE, DARK, GREY, GREY_D, INK, PAPER, RED, WHITE, WOOD, YELLOW } from "./palette";
import type { Kind } from "./palette";
import type { Thing } from "./things";

export const WALL_MORE: Pick<Record<Kind, Thing>, "server" | "mail" | "maps" | "sound" | "board"> = {
  server: {
    w: 28,
    h: 16,
    art: (g, x, y, roll) => {
      g.rect(x, y, 28, 5, INK).rect(x + 1, y + 1, 26, 3, GREY_D);
      for (let i = 0; i < 12; i++) g.dot(x + 2 + i * 2, y + 2, roll(3) ? INK : "#93b07e");
      for (const [i, c] of [RED, BLUE, YELLOW, INK].entries()) {
        const at = x + 3 + i * 6;
        g.rect(at, y + 4, 1, 6 + i, c)
          .rect(at, y + 9 + i, 4 + i, 1, c)
          .rect(at + 3 + i, y + 9 + i, 1, 7 - i, c);
      }
    },
  },
  mail: {
    w: 29,
    h: 16,
    art: (g, x, y, roll) => {
      g.rect(x, y, 29, 16, INK);
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 4; i++) {
          const a = x + 1 + i * 7,
            b = y + 1 + j * 5;
          g.rect(a, b, 6, 4, "#573a2b");
          if (roll(3)) g.rect(a + 1, b + 1 + roll(2), 4, 3 - 1, roll(3) ? WHITE : "#c99a86");
          g.rect(a, b + 4, 6, 1, WOOD);
        }
    },
  },
  maps: {
    w: 30,
    h: 16,
    art: (g, x, y) => {
      g.rect(x, y, 30, 15, INK)
        .rect(x + 1, y + 1, 28, 13, "#a9bfb4")
        .map(
          x + 2,
          y + 2,
          [
            "..gggg......ggg.gggggg..",
            ".gggggg....gggggggggggg.",
            "..gggg.....gg.ggggggggg.",
            "...gg......gggg.gggggg..",
            "....gg....ggggg..gg.g...",
            "....ggg...gggg....g.....",
            "....gg.....gg........gg.",
            "....g......g........ggg.",
            "....g...............gg..",
          ],
          { g: "#8f9a62" },
        )
        .dot(x + 6, y + 4, RED)
        .dot(x + 15, y + 4, RED)
        .dot(x + 23, y + 5, RED)
        .rect(x + 9, y + 3, 1, 1, INK)
        .dot(x + 11, y + 3, INK)
        .dot(x + 13, y + 3, INK)
        .rect(x + 2, y + 15, 1, 1, INK);
    },
  },
  sound: {
    w: 27,
    h: 13,
    art: (g, x, y) => {
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          const a = x + i * 6,
            b = y + 1 + j * 6;
          g.rect(a, b, 5, 5, DARK)
            .rect(a + 1, b + 1, 1, 3, GREY_D)
            .rect(a + 3, b + 1, 1, 3, GREY_D);
        }
      g.rect(x + 14, y, 13, 13, INK)
        .rect(x + 15, y + 1, 11, 11, "#b98d4d")
        .rect(x + 16, y + 2, 9, 9, PAPER)
        .map(
          x + 16,
          y + 2,
          [
            "..kkkkk..",
            ".kkkkkkk.",
            "kkgkkkkkk",
            "kgkrrrkkk",
            "kkkrwrkkk",
            "kkkrrrkgk",
            "kkkkkkgkk",
            ".kkkkkkk.",
            "..kkkkk..",
          ],
          { k: INK, g: GREY, r: RED, w: WHITE },
        );
    },
  },
  board: {
    w: 24,
    h: 14,
    art: (g, x, y) => {
      for (const [i, p] of [
        ["#6b452f", "#d9a27c", "#39424f"],
        ["#97928c", "#84553b", "#7b3a35"],
      ].entries()) {
        const a = x + i * 13;
        g.rect(a, y, 11, 14, INK)
          .rect(a + 1, y + 1, 9, 12, "#b98d4d")
          .rect(a + 2, y + 2, 7, 10, "#54473f")
          .rect(a + 4, y + 3, 3, 2, p[0])
          .rect(a + 4, y + 5, 3, 2, p[1])
          .dot(a + 5, y + 7, p[1])
          .rect(a + 3, y + 8, 5, 4, p[2])
          .rect(a + 5, y + 8, 1, 2, WHITE);
      }
    },
  },
};
