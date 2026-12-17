// What's on the screen of someone at work, by the room's kind, in two frames.
import { BLUE, GREY, INK, RED, WHITE, YELLOW } from "./palette";
import type { Kind } from "./palette";
import { Grid } from "./grid";

/** What's on a screen someone works at (13 × 8 from 8,2), in two frames. */
export function screen(kind: Kind, a: Grid, b: Grid, roll: (n: number) => number) {
  const both = (f: (g: Grid) => void) => {
      f(a);
      f(b);
    },
    line = (g: Grid, y: number, x: number, w: number, c: string) => g.rect(9 + x, y, w, 1, c);
  if (kind === "design") {
    both((g) =>
      g
        .rect(9, 3, 8, 6, "#c9a98a")
        .rect(9, 7, 8, 2, "#6f8a6a")
        .rect(14, 4, 2, 2, YELLOW)
        .rect(18, 3, 2, 1, RED)
        .rect(18, 5, 2, 1, BLUE)
        .rect(18, 7, 2, 1, YELLOW),
    );
    a.dot(12, 6, INK);
    b.dot(13, 5, INK);
  } else if (kind === "data" || kind === "board") {
    const t = [2, 4, 3, 5, 6];
    both((g) => t.forEach((h, i) => g.rect(9 + i * 2, 10 - h - 1, 1, h, i % 2 ? YELLOW : "#86a58a")));
    b.rect(19, 3, 1, 6, WHITE);
    a.rect(19, 5, 1, 4, WHITE);
  } else if (kind === "mail") {
    both((g) => g.rect(10, 3, 9, 6, WHITE).map(10, 3, ["k.......k", ".kk...kk.", "...kkk..."], { k: GREY }));
    b.rect(18, 2, 2, 2, RED);
  } else if (kind === "maps") {
    both((g) =>
      g
        .rect(8, 2, 13, 8, "#7f9fa5")
        .rect(8, 4, 6, 4, "#93a06c")
        .rect(15, 6, 6, 4, "#93a06c")
        .rect(13, 5, 1, 1, "#93a06c"),
    );
    a.rect(16, 4, 2, 2, RED);
    b.rect(16, 3, 2, 2, RED).dot(16, 5, INK);
  } else if (kind === "sound") {
    [2, 4, 6, 3, 5, 2].forEach((h, i) => {
      a.rect(9 + i * 2, 6 - (h >> 1), 1, h, "#c9a25a");
      const k = [4, 2, 4, 6, 2, 5][i];
      b.rect(9 + i * 2, 6 - (k >> 1), 1, k, "#c9a25a");
    });
  } else if (kind === "writing") {
    both((g) => {
      g.rect(10, 2, 9, 8, WHITE);
      for (const [i, w] of [5, 7, 6].entries()) g.rect(11, 3 + i * 2, w, 1, GREY);
    });
    b.rect(11, 9, 3, 1, GREY);
  } else {
    const tint =
      kind === "server"
        ? ["#8fae86", "#8fae86", "#b9c9a8"]
        : kind === "test"
          ? ["#9fb7a0", "#c98d7a", "#9fb7a0"]
          : ["#c9b98f", "#93abb8", "#b98f86"];
    for (let i = 0; i < 4; i++) {
      const x = kind === "server" ? 0 : roll(4),
        w = 3 + roll(7 - x);
      both((g) => {
        if (i < 3) line(g, 3 + i * 2, x, w, tint[i % 3]);
      });
      if (i === 3) line(b, 9, x, Math.min(w, 4), tint[0]);
    }
  }
}
