// What hangs on a wall or stands on the floor (a Thing), and the first wall pieces: a row of books, a window, a clock.
import { Grid } from "./grid";
import { BLUE, GREEN, INK, RED, SKY, WHITE, YELLOW } from "./palette";

// ---- What hangs on a wall: 16 high at most, from the top ----
export interface Thing {
  w: number;
  h: number;
  art: (g: Grid, x: number, y: number, roll: (n: number) => number) => void;
}
export const bookRow = (g: Grid, x: number, y: number, w: number, h: number, roll: (n: number) => number) => {
  for (let i = 0; i < w;) {
    const t = Math.min(1 + roll(2), w - i),
      k = h - roll(3);
    if (roll(7))
      g.rect(x + i, y + h - k, t, k, [RED, BLUE, GREEN, YELLOW, "#8b6a8e", "#c7bda6", "#a0683f"][roll(7)]).dot(
        x + i,
        y + h - k + 1,
        WHITE,
      );
    i += t;
  }
};
export const windowOf: Thing = {
  w: 22,
  h: 16,
  art: (g, x, y, roll) => {
    g.rect(x, y, 22, 15, INK)
      .rect(x + 1, y + 1, 20, 13, WHITE)
      .rect(x + 2, y + 2, 18, 11, SKY)
      .rect(x + 3 + roll(6), y + 4, 6, 1, WHITE)
      .rect(x + 5 + roll(6), y + 5, 5, 1, WHITE);
    for (let i = 0, at = x + 2; at < x + 20; i++) {
      const w = Math.min(3 + roll(3), x + 20 - at),
        h = 3 + roll(4);
      g.rect(at, y + 13 - h, w, h, i % 2 ? "#70898c" : "#82999a");
      at += w;
    }
    g.rect(x + 10, y + 1, 2, 13, WHITE)
      .rect(x - 1, y + 14, 24, 1, WHITE)
      .rect(x - 1, y + 15, 24, 1, INK);
  },
};
export const clock: Thing = {
  w: 9,
  h: 9,
  art: (g, x, y, roll) => {
    g.map(
      x,
      y,
      [
        "..ooooo..",
        ".owwwwwo.",
        "owwwwwwwo",
        "owwwwwwwo",
        "owwwwwwwo",
        "owwwwwwwo",
        "owwwwwwwo",
        ".owwwwwo.",
        "..ooooo..",
      ],
      { o: INK, w: WHITE },
    ).rect(x + 4, y + 2, 1, 3, INK);
    if (roll(2)) g.rect(x + 4, y + 4, 3, 1, RED);
    else g.rect(x + 2, y + 4, 3, 1, RED);
  },
};
