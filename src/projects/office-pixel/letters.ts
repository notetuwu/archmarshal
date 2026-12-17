// The lettering of the rooms' signs: capitals 6 cells high, and how wide words come out.
import { Grid } from "./grid";

// ---- The lettering of the signs: capitals, 6 high ----
const LETTERS: Record<string, string> = {
  A: ".XX.|X..X|X..X|XXXX|X..X|X..X",
  B: "XXX.|X..X|XXX.|X..X|X..X|XXX.",
  C: ".XXX|X...|X...|X...|X...|.XXX",
  D: "XXX.|X..X|X..X|X..X|X..X|XXX.",
  E: "XXXX|X...|XXX.|X...|X...|XXXX",
  F: "XXXX|X...|XXX.|X...|X...|X...",
  G: ".XXX|X...|X.XX|X..X|X..X|.XXX",
  H: "X..X|X..X|XXXX|X..X|X..X|X..X",
  I: "XXX|.X.|.X.|.X.|.X.|XXX",
  J: "..XX|...X|...X|...X|X..X|.XX.",
  K: "X..X|X.X.|XX..|XX..|X.X.|X..X",
  L: "X...|X...|X...|X...|X...|XXXX",
  M: "X...X|XX.XX|X.X.X|X...X|X...X|X...X",
  N: "X..X|XX.X|XX.X|X.XX|X.XX|X..X",
  O: ".XX.|X..X|X..X|X..X|X..X|.XX.",
  P: "XXX.|X..X|X..X|XXX.|X...|X...",
  Q: ".XX.|X..X|X..X|X..X|X.X.|.X.X",
  R: "XXX.|X..X|X..X|XXX.|X.X.|X..X",
  S: ".XXX|X...|.XX.|...X|...X|XXX.",
  T: "XXXXX|..X..|..X..|..X..|..X..|..X..",
  U: "X..X|X..X|X..X|X..X|X..X|.XX.",
  V: "X...X|X...X|X...X|.X.X.|.X.X.|..X..",
  W: "X...X|X...X|X...X|X.X.X|XX.XX|X...X",
  X: "X..X|X..X|.XX.|.XX.|X..X|X..X",
  Y: "X...X|.X.X.|..X..|..X..|..X..|..X..",
  Z: "XXXX|...X|..X.|.X..|X...|XXXX",
  0: ".XX.|X..X|X.XX|XX.X|X..X|.XX.",
  1: ".X.|XX.|.X.|.X.|.X.|XXX",
  2: "XXX.|...X|..X.|.X..|X...|XXXX",
  3: "XXX.|...X|.XX.|...X|...X|XXX.",
  4: "X..X|X..X|XXXX|...X|...X|...X",
  5: "XXXX|X...|XXX.|...X|...X|XXX.",
  6: ".XX.|X...|XXX.|X..X|X..X|.XX.",
  7: "XXXX|...X|..X.|..X.|.X..|.X..",
  8: ".XX.|X..X|.XX.|X..X|X..X|.XX.",
  9: ".XX.|X..X|X..X|.XXX|...X|.XX.",
  " ": "..|..|..|..|..|..",
  "-": "...|...|XXX|...|...|...",
  "&": ".X..|X.X.|.X..|X.XX|X.X.|.X.X",
  ".": ".|.|.|.|.|X",
  "'": "X|X|.|.|.|.",
  "!": "X|X|X|X|.|X",
  "?": "XXX.|...X|.XX.|.X..|....|.X..",
  "/": "..X|..X|.X.|.X.|X..|X..",
  ":": ".|X|.|.|X|.",
  "+": "...|.X.|XXX|.X.|...|...",
  "#": ".X.X.|XXXXX|.X.X.|.X.X.|XXXXX|.X.X.",
  ",": "..|..|..|..|.X|X.",
  "(": ".X|X.|X.|X.|X.|.X",
  ")": "X.|.X|.X|.X|.X|X.",
};
const DOTS = "̈";
const spell = (words: string) =>
  [...words.toUpperCase().normalize("NFD")].filter((c) => c === DOTS || !/\p{M}/u.test(c));
/** Whether the signs' lettering has all of it (other scripts are written in the page's font). */
export const spelled = (words: string) => spell(words).every((c) => c === DOTS || LETTERS[c]);
export const widthOf = (words: string) =>
  spell(words).reduce((w, c) => w + (c === DOTS ? 0 : LETTERS[c].indexOf("|") + 1), -1);
export function write(g: Grid, x: number, y: number, words: string, c: string) {
  let last = x;
  for (const ch of spell(words)) {
    if (ch === DOTS) {
      g.dot(last, y - 2, c).dot(last + 3, y - 2, c);
      continue;
    }
    const rows = LETTERS[ch].split("|");
    g.map(x, y, rows, { X: c });
    last = x;
    x += rows[0].length + 1;
  }
}
