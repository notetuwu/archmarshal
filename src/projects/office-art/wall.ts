// What hangs on a room's wall, by its kind (the board room, a general office, code, design, writing, data, tests).
import type { Kind, Shades } from "./types";
import { each, g, moves, p, r, soft } from "./svg";
import { HAIR, SKIN } from "./colours";
import { board, frames, picture, swatches } from "./wall-kit";
import type { Dot } from "./wall-kit";
import { WALL_MORE } from "./wall-more";

export const WALL: Record<Kind, (d: Shades) => string> = {
  // wood panels, the founders in gold frames, and the company's line going up
  board: (d) =>
    each(6, (i) => r(i * 24, 0, 22, 31, "#4a3022") + r(i * 24 + 2, 2, 18, 27, "#5f402d")) +
    [
      [4, 0],
      [112, 4],
    ]
      .map(([x, k]) =>
        g(
          x,
          1,
          1,
          r(0, 0, 26, 29, "#c29a52") +
            r(2, 2, 22, 25, "#2c2230") +
            r(5, 19, 16, 8, k ? "#5b3a52" : "#34465f") +
            r(9, 8, 8, 10, SKIN[k ? 1 : 2]) +
            r(8, 5, 10, 5, HAIR[k ? 0 : 5][0]) +
            r(12, 19, 2, 6, "#e9e2d0"),
        ),
      )
      .join("") +
    g(
      37,
      1,
      1,
      r(0, 0, 68, 29, "#c29a52") +
        r(2, 2, 64, 25, "#241a1c") +
        each(3, (i) => r(6, 8 + i * 6, 56, 0.8, "#6a5234")) +
        `<path d="M6 23 L17 18 L27 20 L39 12 L48 14 L61 6" fill="none" stroke="${d.accent}" stroke-width="2.4" shape-rendering="auto"/>`,
    ),
  // a window on the night, and a clock
  general: (d) =>
    r(0, 0, 96, 30, "#0b1120") +
    r(2, 2, 92, 26, "#16233f") +
    r(74, 6, 8, 8, "#f2e6b8") +
    [
      [12, 7],
      [27, 12],
      [40, 5],
      [58, 9],
      [66, 17],
    ]
      .map(([x, y], i) => r(x, y, 1.6, 1.6, "#dfe8ff", moves("led", i * 0.6)))
      .join("") +
    each(9, (i) => {
      const h = [8, 13, 6, 16, 10, 14, 7, 12, 9][i];
      return (
        r(2 + i * 10.2, 28 - h, 10.2, h, "#0c1426") + r(5 + i * 10.2, 31 - h, 1.8, 1.8, i % 3 ? "#f0c67e" : d.accent)
      );
    }) +
    r(47, 2, 2, 26, "#0b1120") +
    soft(
      `<circle cx="120" cy="15" r="13" fill="#0b1120"/><circle cx="120" cy="15" r="10.5" fill="#e9edf5"/><path d="M120 8.5V15L125 18" fill="none" stroke="#22304a" stroke-width="2"/>`,
    ),
  // the branches of a repository
  code: (d) =>
    board(
      d,
      r(9, 9, 92, 2, d.accent) +
        r(27, 11, 2, 9, "#e8b45f") +
        r(27, 19, 40, 2, "#e8b45f") +
        r(65, 11, 2, 9, "#e8b45f") +
        r(75, 11, 2, 12, "#7fb6f0") +
        r(75, 22, 26, 2, "#7fb6f0") +
        (
          [
            [9, 7, d.accent],
            [25, 7, d.accent],
            [43, 17, "#e8b45f"],
            [63, 7, d.accent],
            [87, 20, "#7fb6f0"],
            [97, 7, "#e6f3ff"],
          ] as Dot[]
        )
          .map(([x, y, c]) => r(x, y, 6, 6, "#0e1a2a") + r(x + 1, y + 1, 4, 4, c))
          .join("") +
        each(4, (i) => r(111, 7 + i * 5, [18, 24, 12, 20][i], 2.4, i === 2 ? "#e8b45f" : d.accent, 'opacity=".75"')),
    ),
  // a pin board
  design: () =>
    r(0, 2, 142, 27, "#7d5058") +
    r(0, 1, 142, 3, "#c98a66") +
    g(5, 2, 1, picture(35, 24)) +
    g(44, 4, 1, swatches(2, 12, 10, ["#c96f58", "#4f83a4", "#f0c67e", "#79ab8c"], true)) +
    g(77, 4, 1, r(0, 0, 29, 22, "#f3cfa2") + p("2,20 9,9 15,16 20,10 27,17 27,20", "#b25a60")) +
    g(111, 4, 1, swatches(2, 9.5, 5.6, ["#c96f58", "#4f83a4", "#f0c67e", "#79ab8c", "#8c72a6", "#bd98ff"])),
  // a white board with notes
  writing: (d) =>
    r(0, 0, 142, 30, "#8b97aa") +
    r(2, 2, 138, 26, "#e8ecf2") +
    each(3, (i) => r(8, 7 + i * 6, [40, 32, 37][i], 2, "#7d8aa0")) +
    r(8, 7, 22, 2, d.box) +
    each(
      4,
      (i) =>
        r(60 + i * 19, 6 + (i % 2) * 4, 14, 14, ["#f7d774", "#f2a7a0", "#a5d8b4", "#a9c8f5"][i]) +
        r(62.5 + i * 19, 10 + (i % 2) * 4, 9, 1.4, "#5a5648") +
        r(62.5 + i * 19, 13 + (i % 2) * 4, 6, 1.4, "#5a5648"),
    ) +
    r(50, 28, 26, 2.5, "#5d697d"),
  // a chart
  data: (d) =>
    board(
      d,
      each(4, (i) => r(8, 7 + i * 5.5, 84, 0.8, d.accent, 'opacity=".2"')) +
        `<path d="M8 22 L20 17 L32 19 L44 11 L56 14 L68 8 L80 10 L92 5" fill="none" stroke="${d.accent}" stroke-width="2.2" shape-rendering="auto"/>` +
        each(7, (i) => {
          const h = [6, 10, 8, 14, 11, 17, 13][i];
          return r(
            100 + i * 5.4,
            25 - h,
            3.8,
            h,
            i === 5 ? "#f0c67e" : d.accent,
            moves("grow", i * 0.8, "animation-duration:7s"),
          );
        }),
    ),
  // screens of results
  test: (d) =>
    frames(d, (i) =>
      [
        [5, 11, 17, 6],
        [21, 10, 16, 5],
        [20, 9, 15, 21],
        [18, 7, 13, 20],
      ][i]
        .map((w, j) =>
          r(
            4,
            4.5 + j * 5,
            w,
            2.4,
            (i * 2 + j) % 4 === 3 ? "#e6f3ff" : d.accent,
            moves("draw", i * 1.3 + j * 0.5, "animation-duration:9s"),
          ),
        )
        .join(""),
    ),
  ...WALL_MORE,
};
