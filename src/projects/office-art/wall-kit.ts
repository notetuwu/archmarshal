// The pieces a room's wall is made of: pictures, swatches, screens in frames, a board, and the shelf of books at its
// right end.
import { each, g, p, r } from "./svg";
import type { Shades } from "./types";

// ---- The furniture. A wall piece is 142 × 31; a side piece stands in a column 36 wide, and says how high it is. ----
export const picture = (w: number, h: number) =>
  r(0, 0, w, h, "#3a2638") +
  r(1, 1, w - 2, h - 2, "#d9a878") +
  r(3, 3, w - 6, h - 6, "#8f74c8") +
  r(w * 0.27, h * 0.22, w * 0.17, h * 0.24, "#ffcf7d") +
  `<svg x="3" y="3" width="${w - 6}" height="${h - 6}" viewBox="0 0 32 20" preserveAspectRatio="none" shape-rendering="auto">${p("9,20 20,6 32,18 32,20", "#594590") + p("0,20 0,15 7,10 16,18 25,11 32,16 32,20", "#3d2e5e")}</svg>`;
export const swatches = (cols: number, w: number, h: number, list: string[], pin = false) =>
  list
    .map((c, i) => {
      const x = (i % cols) * (w + 3),
        y = Math.floor(i / cols) * (h + 2.5);
      return r(x, y, w, h, c) + (pin ? r(x + w / 2 - 1, y + 1.5, 2, 2, "#fff") : "");
    })
    .join("");
export const frames = (d: Shades, inner: (i: number) => string) =>
  each(4, (i) =>
    g(
      i * 36,
      1.5,
      1,
      r(0, 0, 34, 28.5, "#101c30") + r(2, 2, 30, 23.5, d.screen) + r(2, 2, 30, 1, d.accent, 'opacity=".4"') + inner(i),
    ),
  );
export const board = (d: Shades, inner: string) => r(0, 1, 142, 29, "#0e1a2a") + r(2, 3, 138, 25, d.screen) + inner;
export type Dot = [number, number, string];

/** A shelf of books, 80 × 29, at the wall's right end. */
export const shelf =
  r(1.5, 0, 77, 24, "#1a1d36", 'opacity=".9"') +
  (
    [
      [10, "#b9606c"],
      [13, "#6fa98c"],
      [15, "#5580b4"],
      [18, "#8d70ba"],
      [12, "#d9b679"],
      [14, "#b9606c"],
      [17, "#6fa98c"],
      [10, "#3f7fa4"],
      [13, "#8d70ba"],
      [16, "#e0b868"],
      [18, "#b5644c"],
      [12, "#6fa070"],
      [14, "#3f7f90"],
    ] as [number, string][]
  )
    .map(
      ([h, c], i) =>
        r(4.5 + i * 4.85, 23 - h, 3.8, h, c) + r(4.5 + i * 4.85, 24.5 - h, 3.8, 1.6, "#fff", 'opacity=".28"'),
    )
    .join("") +
  r(0, 23, 80, 3.5, "#c98a60") +
  r(2.5, 26.5, 76, 2, "#0a0f1c", 'opacity=".4"');
