// What hangs on the wall of the other kinds of room: server, mail, maps and sound.
import type { Kind, Shades } from "./types";
import { each, g, moves, p, r } from "./svg";
import { board } from "./wall-kit";

export const WALL_MORE: Pick<Record<Kind, (d: Shades) => string>, "server" | "mail" | "maps" | "sound"> = {
  // machines, blinking
  server: (d) =>
    each(4, (i) =>
      g(
        i * 36,
        0,
        1,
        r(0, 0, 34, 31, "#0c1426") +
          r(1.5, 1.5, 31, 28, "#2a374c") +
          each(
            4,
            (j) =>
              r(4, 4 + j * 6.4, 26, 4.8, "#0c1426") +
              r(6, 5.6 + j * 6.4, 10, 1.4, "#3d4d68") +
              each(3, (k) =>
                r(
                  19 + k * 3.6,
                  5.2 + j * 6.4,
                  2.2,
                  2.2,
                  (i + j + k) % 4 ? d.accent : "#f5c173",
                  moves("led", (i * 5 + j * 3 + k) * 0.37),
                ),
              ),
          ),
      ),
    ),
  // pigeonholes with letters
  mail: (d) =>
    r(0, 0, 142, 31, "#8a5a41") +
    each(21, (i) => {
      const x = 2.5 + (i % 7) * 19.8,
        y = 2.5 + Math.floor(i / 7) * 9,
        full = (i * 7) % 5;
      return (
        r(x, y, 18, 7.6, "#2b1d22") +
        (full > 1
          ? r(x + 2, y + 2, 14, 5.6, full === 2 ? d.accent : "#eee7da") + r(x + 2, y + 3.6, 14, 1, "#b9ad98")
          : "")
      );
    }),
  // a map of the world
  maps: (d) =>
    board(
      d,
      p("10,8 22,5 34,7 38,12 28,14 26,19 20,16 12,13", "#6fb389") +
        p("28,19 36,19 38,23 32,27 28,24", "#6fb389") +
        p("58,7 70,5 74,10 66,13 58,11", "#6fb389") +
        p("60,14 72,14 76,19 70,26 64,22", "#6fb389") +
        p("76,6 98,4 114,7 118,13 104,16 98,20 88,15 78,13", "#6fb389") +
        p("110,20 122,19 126,24 114,26", "#6fb389") +
        `<path d="M31 10 Q48 -1 66 9 T108 11" fill="none" stroke="#fff" stroke-width="1.3" stroke-dasharray="3 2" shape-rendering="auto"/>` +
        r(29, 8, 4, 4, "#ff7a6b") +
        r(106, 9, 4, 4, "#ff7a6b"),
    ),
  // foam, and a recording
  sound: (d) =>
    r(0, 0, 142, 31, "#4a3029") +
    each(15, (i) => r(1 + i * 9.5, 0, 5.5, 31, i % 2 ? "#65443a" : "#5a3b33")) +
    r(24, 3, 95, 25, "#1b1a27") +
    [3, 8, 14, 18, 12, 6, 3, 10, 17, 20, 14, 8, 4, 7, 5, 9, 16, 21, 18, 11, 5, 8, 13, 17, 12, 7, 10, 14, 9, 4]
      .map((h, i) => r(27 + i * 3, 15.5 - h / 2, 1.9, h, d.accent, moves("wave", i * 0.31, "animation-duration:1.6s")))
      .join(""),
};
