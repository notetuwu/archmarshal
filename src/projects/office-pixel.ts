// The office's usual pictures (Office.tsx): pixel art on one grid. Everything is drawn into a small grid of cells and
// shown at a whole number of screen pixels a cell, so no pixel is bigger than another: flat colours from a short,
// muted palette, a dark outline, light from the upper left, no glow, no gradients, no see-through. What makes it a
// place is that nothing is a copy: people differ in hair, clothes and what's on their desks (the same each time). A room
// is arranged as in the other style, the one with the glow (office-art.ts): the desks evenly on a carpet in the middle,
// furniture down both sides with a plant in each corner, and on the wall the sign, the room's own piece, the books.
import type { RoomColour, RoomKind } from "../../shared/office";
import type { RoomLook, Seat } from "./office-art";

type Kind = RoomKind | "board";
const INK = "#2a2228",
  WHITE = "#efe6d2",
  PAPER = "#e2d4b4",
  RED = "#b4493f",
  YELLOW = "#d9a441",
  GREEN = "#5f8a4e",
  LEAF = "#47703f",
  LEAF2 = "#7ba35a",
  BLUE = "#4f7396",
  SKY = "#9dbcc4";
const WOOD = "#9a6a45",
  WOOD_L = "#b98558",
  WOOD_D = "#74492f",
  GREY = "#8b8a8c",
  GREY_L = "#aeaca8",
  GREY_D = "#5c5b63",
  DARK = "#3b3840",
  POT = "#b0643f";

// ---- The grid ----
class Grid {
  private cells = new Map<number, string>();
  /** A corner of the grid may lie left of or above 0. */
  rect(x: number, y: number, w: number, h: number, c: string) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.cells.set((j + 500) * 4096 + i + 500, c);
    return this;
  }
  dot(x: number, y: number, c: string) {
    return this.rect(x, y, 1, 1, c);
  }
  /** A box with an outline, its corners left out. */
  box(x: number, y: number, w: number, h: number, c: string, line = INK) {
    return this.rect(x + 1, y, w - 2, h, line)
      .rect(x, y + 1, w, h - 2, line)
      .rect(x + 1, y + 1, w - 2, h - 2, c);
  }
  /** A picture written as rows of letters, each a colour of `pal`; "." and letters that aren't in it: nothing. */
  map(x: number, y: number, rows: string[], pal: Record<string, string>) {
    rows.forEach((row, j) =>
      [...row].forEach((ch, i) => {
        if (pal[ch]) this.dot(x + i, y + j, pal[ch]);
      }),
    );
    return this;
  }
  /** As SVG: one path a colour, its cells joined into the biggest boxes. */
  out(): string {
    const left = new Map([...this.cells].sort((a, b) => a[0] - b[0])),
      paths = new Map<string, string>();
    for (const [at, c] of left) {
      if (!left.has(at)) continue;
      let w = 1,
        h = 1;
      while (left.get(at + w) === c) w++;
      for (;;) {
        let whole = true;
        for (let i = 0; i < w && whole; i++) whole = left.get(at + h * 4096 + i) === c;
        if (!whole) break;
        h++;
      }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) left.delete(at + j * 4096 + i);
      paths.set(c, `${paths.get(c) || ""}M${(at % 4096) - 500} ${Math.floor(at / 4096) - 500}h${w}v${h}h-${w}z`);
    }
    return [...paths].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join("");
  }
}
/** Numbers that look thrown, the same for the same words. */
function dice(words: string) {
  let n = 2166136261;
  for (const ch of words) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  return (sides: number) => {
    n = (Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9) | 0;
    const v = (n ^ (n >>> 13)) >>> 0;
    return v % sides;
  };
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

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
const spelled = (words: string) => spell(words).every((c) => c === DOTS || LETTERS[c]);
const widthOf = (words: string) =>
  spell(words).reduce((w, c) => w + (c === DOTS ? 0 : LETTERS[c].indexOf("|") + 1), -1);
function write(g: Grid, x: number, y: number, words: string, c: string) {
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

// ---- Rooms' colours: wall, its lighter and darker, the floor covering (and its darker) ----
interface Paint {
  wall: string;
  light: string;
  dark: string;
  rug: string;
  rugD: string;
  cloth: string;
  /** The clothes that are too close to it. */ like?: string;
}
const PAINT: Record<RoomColour | "gold", Paint> = {
  green: {
    wall: "#7f9272",
    light: "#93a584",
    dark: "#647659",
    rug: "#596e58",
    rugD: "#4d604d",
    cloth: "#6d8f5f",
    like: "#5d7a55",
  },
  violet: {
    wall: "#8c7b8e",
    light: "#a08ea1",
    dark: "#6f6073",
    rug: "#6b566d",
    rugD: "#5d4a60",
    cloth: "#8a6b93",
    like: "#8b6a8e",
  },
  blue: {
    wall: "#748a99",
    light: "#889eab",
    dark: "#5a6f7e",
    rug: "#4d6273",
    rugD: "#425565",
    cloth: "#56789a",
    like: "#54708a",
  },
  amber: {
    wall: "#b8935c",
    light: "#c9a670",
    dark: "#967546",
    rug: "#8d5f3c",
    rugD: "#7b5132",
    cloth: "#bd8a3f",
    like: "#b5764a",
  },
  rose: {
    wall: "#ad7f79",
    light: "#be948d",
    dark: "#8d645f",
    rug: "#87504f",
    rugD: "#754344",
    cloth: "#ad5f60",
    like: "#a8503f",
  },
  teal: {
    wall: "#698d89",
    light: "#7ea19c",
    dark: "#52736f",
    rug: "#416664",
    rugD: "#375857",
    cloth: "#4a8581",
    like: "#3f6f6c",
  },
  lime: { wall: "#9a9a62", light: "#acac75", dark: "#7d7d4c", rug: "#71703f", rugD: "#626135", cloth: "#8b8c48" },
  slate: {
    wall: "#85858b",
    light: "#98989d",
    dark: "#69696f",
    rug: "#595a63",
    rugD: "#4d4e57",
    cloth: "#6c7482",
    like: "#4a4a55",
  },
  gold: { wall: "#51654f", light: "#627761", dark: "#3f503f", rug: "#7a2f34", rugD: "#68272d", cloth: "#39424f" },
};

// ---- People, from behind. H hair, h its light, d its dark, s skin, e skin's dark, c cap or clothes, k its dark, o outline ----
const HEADS: string[][] = [
  // short
  [
    "...ooooo...",
    "..ohhHHHo..",
    ".ohhHHHHHo.",
    ".ohHHHHHHo.",
    ".oHHHHHHdo.",
    ".oHHHHHHdo.",
    ".oHHHHHddo.",
    ".oodHHddoo.",
    "...osseo...",
    "...osseo...",
  ],
  // long, over the shoulders
  [
    "...ooooo...",
    "..ohhHHHo..",
    ".ohhHHHHHo.",
    ".ohHHHHHHo.",
    "ohhHHHHHHdo",
    "ohHHHHHHHdo",
    "ohHHHdHHHdo",
    "ohHHHdHHHdo",
    "oHHHHdHHddo",
    "oHHHdHHHddo",
    ".oHHdHHddo.",
    "..oodoodo..",
  ],
  // a bun
  [
    "....ooo....",
    "...ohHHo...",
    "...oHHdo...",
    "..oodddoo..",
    ".ohhHHHHHo.",
    ".ohHHHHHHo.",
    ".oHHHHHHdo.",
    ".oHHHHHddo.",
    ".oodHdddoo.",
    "...osseo...",
    "...osseo...",
  ],
  // curls
  [
    "...oo.oo...",
    "..ohhoHHoo.",
    ".ohhHHhHHHo",
    "ohHHHHHHHdo",
    "oHhHHdHHHHo",
    "ohHHHHHhHdo",
    "oHHdHHHHddo",
    ".oHHHdHHdo.",
    "..oodoodo..",
    "...osseo...",
  ],
  // going bald
  [
    "...ooooo...",
    "..osssseo..",
    ".ossssssso.",
    ".osssssseo.",
    ".oHssssedo.",
    ".oHHsseHdo.",
    ".oHHHHHddo.",
    ".oodHHddoo.",
    "...osseo...",
    "...osseo...",
  ],
  // a ponytail
  [
    "...ooooo...",
    "..ohhHHHo..",
    ".ohhHHHHHo.",
    ".ohHHHHHHo.",
    ".oHHcccHdo.",
    ".oHHohoHdo.",
    ".oHoHHdodo.",
    ".ooohHdooo.",
    "...oHHdo...",
    "...oHHdo...",
    "....oHdo...",
    ".....oo....",
  ],
  // a cap, worn the right way round
  [
    "...ooooo...",
    "..occcccko.",
    ".occccccko.",
    ".occccccko.",
    ".occkkkcko.",
    ".okHHHHHko.",
    ".oHHHHHddo.",
    ".oodHHddoo.",
    "...osseo...",
    "...osseo...",
  ],
  // a beanie
  [
    "....ooo....",
    "...occko...",
    "..occccko..",
    ".occccccko.",
    ".occccccko.",
    ".oWWWWWWWo.",
    ".oHHHHHddo.",
    ".oodHHddoo.",
    "...osseo...",
    "...osseo...",
  ],
];
const HAIR = [
  ["#3a2c2a", "#54403a", "#2b2022"],
  ["#6b452f", "#885c3e", "#523322"],
  ["#a5693a", "#c2854c", "#82502c"],
  ["#c4a05a", "#dabb77", "#a08042"],
  ["#2e2b33", "#45414d", "#211f26"],
  ["#97928c", "#b4afa7", "#77736f"],
  ["#8a3f2e", "#a9543c", "#6b2f24"],
];
const SKINS = [
  ["#d9a27c", "#b98262"],
  ["#b57a55", "#956143"],
  ["#84553b", "#6a422e"],
  ["#e6bc99", "#c79a78"],
  ["#5f3d2d", "#4b2f23"],
];
const CLOTHES = ["#a8503f", "#54708a", "#c39a45", "#5d7a55", "#8b6a8e", "#c7bda6", "#4a4a55", "#b5764a", "#3f6f6c"];
const darker: Record<string, string> = {
  "#a8503f": "#86402f",
  "#54708a": "#42596f",
  "#c39a45": "#9c7a34",
  "#5d7a55": "#4a6344",
  "#8b6a8e": "#6f5472",
  "#c7bda6": "#a0977f",
  "#4a4a55": "#393943",
  "#b5764a": "#915c38",
  "#3f6f6c": "#325856",
};
/** The shoulders, 17 wide to the head's 11, narrower towards the chair: all that shows of the back under the head. */
const SHOULDERS = [
  "....ooooooooo....",
  "....ccccccccc....",
  "...ccccccccccc...",
  "...ccccccccccc...",
  ".occccccccccccko.",
  "..occccccccccko..",
];
/** The left sleeve, from the desk beside the head down to the shoulder, and the hand at its end (drawn over it, so that
 *  it can move without coming off); and that arm with the hand at the head, the elbow out. The right ones are these
 *  turned over, but for the raised arm, which is only ever the right. */
const SLEEVE = ["occo", "occc", "occc", "occc", ".occ"],
  HAND = [".oo.", "osso", "osso"],
  ATHEAD = ["..ooo", ".osso", "occo.", "occo.", "occo.", "occco", ".occc", ".occc", "..occ"];
const RAISED = [
  "...ooo",
  "..osso",
  "..osso",
  "..occo",
  "..occo",
  ".occo.",
  ".occo.",
  ".occo.",
  ".ccko.",
  ".ccko.",
  ".cko..",
];
const mirror = (rows: string[]) => rows.map((r) => [...r].reverse().join(""));

/** Small things on a desk: 7 wide at most, standing on their last row. */
const CLUTTER: { rows: string[]; pal: Record<string, string> }[] = [
  { rows: ["wwww.", "wrrwk", "wwww.", ".ww.."], pal: { w: WHITE, r: RED, k: WHITE } },
  { rows: [".aaaa", ".aaaa", "bbbbb", "ccccb"], pal: { a: PAPER, b: "#c3b48f", c: WHITE } },
  { rows: ["..l..", "l.L.l", ".lLl.", ".ppp.", ".ppq."], pal: { l: LEAF2, L: LEAF, p: POT, q: "#8c4d30" } },
  {
    rows: [".rrrrr", ".RRRRR", "bbbbb.", "BBBBB.", ".yyyyy"],
    pal: { r: RED, R: "#8c382f", b: BLUE, B: "#3d5b78", y: YELLOW },
  },
  { rows: ["yyyy.", "yyyyy", "...kk", "...k.", ".kkkk"], pal: { y: YELLOW, k: DARK } },
  { rows: [".yy..", ".ykr.", "yyyy.", "yyyy."], pal: { y: "#e0b84f", k: INK, r: "#c96f35" } },
  { rows: [".g.", ".g.", "ggg", "gGg", "gGg"], pal: { g: GREEN, G: WHITE } },
  { rows: ["kkkkk", "kssgk", "kgggk", "kkkkk"], pal: { k: WOOD_D, s: SKY, g: GREEN } },
  { rows: ["yyyy", "yyyy", "yoyy", "yyyy"], pal: { y: "#e3cf74", o: "#a08f45" } },
  { rows: [".rr..", "crrrc", "ccccc"], pal: { r: "#c98d4a", c: WHITE } },
];

// ---- One place: 29 wide, 36 high; the monitor's middle is at 14 ----
const FRAME = (n: 1 | 2, inner: string, beat: string) => `<g class="ox-f${n}" style="${beat}">${inner}</g>`;
function place(kind: Kind, paint: Paint, seat: Seat | undefined, at: string, pitch: number): string {
  const st = seat?.state,
    here = st === "working" || st === "waiting" || st === "error",
    roll = dice(seat?.id || at);
  const g = new Grid(),
    board = kind === "board",
    [top, topL, topD] = board ? ["#7a4630", "#965a3c", "#593021"] : [WOOD, WOOD_L, WOOD_D];
  // the desk, lit from the left; the board's is one long table
  const x0 = board ? Math.floor(14.5 - pitch / 2) : 0,
    w = board ? Math.ceil(pitch) + 1 : 29;
  g.rect(2, 28, 25, 2, paint.rugD);
  g.rect(2, 22, 3, 7, INK).rect(3, 22, 1, 6, topD).rect(24, 22, 3, 7, INK).rect(25, 22, 1, 6, topD);
  g.rect(x0, 11, w, 12, INK)
    .rect(x0 + (board ? 0 : 1), 12, w - (board ? 0 : 2), 7, top)
    .rect(x0 + (board ? 0 : 1), 12, w - (board ? 0 : 2), 1, topL)
    .rect(x0 + (board ? 0 : 1), 19, w - (board ? 0 : 2), 3, topD);
  g.rect(2 + roll(5), 15, 4, 1, topD).rect(19 + roll(4), 17, 5, 1, topD);
  // what this one keeps there
  if (seat) {
    const a = roll(CLUTTER.length),
      b = (a + 1 + roll(CLUTTER.length - 1)) % CLUTTER.length,
      many = roll(4);
    for (const [i, c] of [a, b].entries()) {
      if (many === 0 && i) continue;
      const it = CLUTTER[c];
      g.map(i ? 22 + roll(2) : 1 + roll(2), 17 - it.rows.length + roll(2), it.rows, it.pal);
    }
  }
  // the monitor
  const lit = here || st === "done",
    glass =
      st === "error"
        ? "#7e3a35"
        : st === "waiting"
          ? "#8a6a34"
          : st === "done"
            ? "#4b6b48"
            : lit
              ? "#34444c"
              : "#2f2d34";
  const frame = roll(3) ? GREY_D : "#cfc6b0";
  g.box(6, 0, 17, 12, frame).rect(8, 2, 13, 8, glass).rect(12, 12, 5, 1, INK);
  if (!lit) g.rect(9, 3, 2, 1, "#45424b").dot(9, 4, "#45424b");
  let s = "",
    late = "";
  const beat = `animation-duration:${(5 + roll(5)) / 10}s;animation-delay:-${roll(10) / 10}s`,
    slow = `animation-duration:${14 + roll(16)}00ms;animation-delay:-${roll(20)}00ms`;
  if (st === "done") g.map(10, 3, ["......w", ".....ww", "w...ww.", "ww.ww..", ".www...", "..w...."], { w: WHITE });
  else if (st === "error") g.map(11, 3, ["w...w", ".w.w.", "..w..", ".w.w.", "w...w"], { w: WHITE });
  else if (st === "waiting") g.rect(10, 4, 9, 1, WHITE).rect(10, 6, 6, 1, WHITE).rect(10, 8, 3, 1, YELLOW);
  else if (lit) {
    const a = new Grid(),
      b = new Grid();
    screen(kind, a, b, roll);
    s += g.out() + FRAME(1, a.out(), slow) + FRAME(2, b.out(), slow);
  }
  if (!s) s = g.out();
  // the chair, and who's on it
  const c = new Grid(),
    seatC = board ? "#7b3a35" : ["#5b5a63", "#6e5a4a", paint.cloth, "#4d5a66"][roll(4)],
    seatD = board ? "#5e2b29" : INK,
    cx = 14;
  if (!here) {
    // (Nobody in: pushed up, or left turned, as they went.)
    const off = seat ? roll(5) - 2 : 0;
    c.rect(cx - 5 + off, 34, 11, 1, INK)
      .dot(cx - 5 + off, 35, INK)
      .dot(cx + 5 + off, 35, INK)
      .rect(cx + off, 31, 1, 3, INK)
      .box(cx - 6 + off, 22, 13, 9, seatC)
      .rect(cx - 4 + off, 23, 9, 1, board ? "#95504a" : GREY)
      .rect(cx - 5 + off, 29, 11, 1, seatD);
    if (board)
      c.dot(cx - 3 + off, 26, YELLOW)
        .dot(cx + off, 26, YELLOW)
        .dot(cx + 3 + off, 26, YELLOW);
    return s + c.out();
  }
  // (Nobody wears the colour of their carpet: they would fade into it.)
  const wear = CLOTHES.filter((x) => x !== paint.like);
  const hair = HAIR[roll(HAIR.length)],
    skin = SKINS[roll(SKINS.length)],
    cloth = board ? ["#39424f", "#4a3d45", "#5a5348", "#2f3a3a"][roll(4)] : wear[roll(wear.length)],
    clothD = darker[cloth] || INK,
    cap = CLOTHES[roll(CLOTHES.length)];
  const head = HEADS[board ? [0, 1, 2, 4, 5, 3][roll(6)] : roll(HEADS.length)];
  const pal = { o: INK, H: hair[0], h: hair[1], d: hair[2], s: skin[0], e: skin[1], c: cap, k: darker[cap], W: WHITE },
    body = { o: INK, c: cloth, k: clothD };
  // (Those at work: the elbows go up and down in turn, the head a little with them.)
  const back = { ...body, s: skin[0] },
    heads = new Grid().map(9, 10, head, pal);
  c.map(6, 17, SHOULDERS, back);
  if (st === "error") s += c.map(5, 13, ATHEAD, back).map(19, 13, mirror(ATHEAD), back).out() + heads.out();
  else if (st === "waiting")
    s += c.map(6, 17, SLEEVE, back).map(6, 15, HAND, back).map(18, 11, RAISED, back).out() + heads.out();
  else {
    // (The hands go up and down in turn, over the sleeves, which stay.)
    const hands = (left: number, right: number) =>
      new Grid()
        .map(6, 15 - left, HAND, back)
        .map(19, 15 - right, mirror(HAND), back)
        .out();
    s +=
      c.map(6, 17, SLEEVE, back).map(19, 17, mirror(SLEEVE), back).out() +
      FRAME(1, hands(1, 0), beat) +
      FRAME(2, hands(0, 1), beat) +
      heads.out();
  }
  // the chair's back, in front of them
  const b = new Grid();
  b.rect(cx - 5, 35, 11, 1, INK)
    .dot(cx - 5, 36, INK)
    .dot(cx + 5, 36, INK)
    .rect(cx, 33, 1, 2, INK)
    .box(cx - 6, 23, 13, 10, seatC)
    .rect(cx - 4, 24, 9, 1, board ? "#95504a" : GREY)
    .rect(cx - 5, 31, 11, 1, seatD);
  if (board)
    b.dot(cx - 3, 28, YELLOW)
      .dot(cx, 28, YELLOW)
      .dot(cx + 3, 28, YELLOW);
  s += b.out();
  if (st === "waiting" || st === "error") {
    const t = new Grid(),
      c2 = st === "waiting" ? INK : RED;
    t.box(24, -5, 10, 11, WHITE)
      .map(25, 5, ["wwo", "wo.", "o.."], { w: WHITE, o: INK })
      .map(
        27,
        -3,
        st === "waiting"
          ? ["XXX.", "...X", ".XX.", ".X..", "....", ".X.."]
          : [".XX", ".XX", ".XX", ".XX", "...", ".XX"],
        { X: c2 },
      );
    late = `<g class="ox-hop" style="${slow}">${t.out()}</g>`;
  }
  return s + late;
}
/** What's on a screen someone works at (13 × 8 from 8,2), in two frames. */
function screen(kind: Kind, a: Grid, b: Grid, roll: (n: number) => number) {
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

// ---- What hangs on a wall: 16 high at most, from the top ----
interface Thing {
  w: number;
  h: number;
  art: (g: Grid, x: number, y: number, roll: (n: number) => number) => void;
}
const bookRow = (g: Grid, x: number, y: number, w: number, h: number, roll: (n: number) => number) => {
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
const windowOf: Thing = {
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
const clock: Thing = {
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
const WALL: Record<Kind, Thing> = {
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

// ---- What stands on the floor: 16 wide and 22 high at most, so that a plant fits under it beside one row of desks ----
const plant: Thing = {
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
const drawers: Thing = {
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
const shelf: Thing = {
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
const cabinet: Thing = {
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
const easel: Thing = {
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
const samples: Thing = {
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
const sideTable: Thing = {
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
const SIDES: Record<Kind, [Thing, Thing]> = {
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
const wallBooks: Thing = {
  w: 24,
  h: 13,
  art: (g, x, y, roll) => {
    g.rect(x + 1, y, 22, 11, "#3a2b28");
    bookRow(g, x + 2, y + 2, 20, 9, roll);
    g.rect(x, y + 11, 24, 1, WOOD_L).rect(x, y + 12, 24, 1, INK);
  },
};

// ---- A room ----
const CELL = 31,
  ROW = 39,
  TOP = 22,
  SIDE = 18;
/** A room colour as this style paints it (the dots in the rooms' settings). */
export const paintOf = (c: RoomColour) => PAINT[c].wall;
/** How big a cell of the grid is on the screen, the same for all the rooms: 3 pixels where two desks fit between the
 *  furniture that way and rooms for so many chats each fit into `high`, else 2; always a whole number of the screen's
 *  own pixels. */
export function cellFor(px: number, ratio: number, counts: number[] = [], high = Infinity): number {
  const of = (n: number) => Math.max(1, Math.round(n * ratio)) / ratio,
    big = of(3),
    W = Math.floor(px / big);
  return W >= CELL * 2 + SIDE * 2 + 5 && counts.reduce((sum, n) => sum + pixelLayout(n, W).height * big + 8, 0) <= high
    ? big
    : of(2);
}

/** Where the seats are in a room `W` cells wide: evenly in the middle, `pitch` apart. `sided`: there's room for
 *  furniture at both sides (but in a very narrow place). A row is filled up with empty desks, but for the board
 *  (`exact`): that has a seat for each chat and no more, in the middle. */
export function pixelLayout(
  n: number,
  W: number,
  exact = false,
): { at: [number, number][]; sided: boolean; pitch: number; height: number } {
  const inner = W - 6,
    sided = inner - SIDE * 2 + 1 >= CELL * 2,
    area = sided ? inner - SIDE * 2 : inner;
  const cols = Math.max(1, Math.floor((area + 1) / CELL)),
    rows = Math.max(1, Math.ceil(n / cols)),
    pitch = area / cols,
    need = TOP + 1 + rows * ROW + 3;
  // (A room is never lower than its furniture: a lone row of desks then stands in the middle of the floor.)
  const height = sided ? Math.max(TOP + 50, need) : need,
    top = TOP + 1 + Math.floor((height - need) / 2),
    from = sided ? 3 + SIDE : 3;
  const places = exact ? Math.max(1, n) : cols * rows,
    inRow = (i: number) => Math.min(cols, places - Math.floor(i / cols) * cols);
  return {
    at: Array.from({ length: places }, (_, i): [number, number] => [
      Math.round(from + pitch * ((i % cols) + 0.5 + (cols - inRow(i)) / 2) - 14.5),
      top + Math.floor(i / cols) * ROW,
    ]),
    sided,
    pitch,
    height,
  };
}

/** A column of furniture: its piece at the top, a plant at the bottom; a long room has more between them (what stands
 *  across the room, a side table, the piece again), spread evenly. */
function column(
  g: Grid,
  left: number,
  first: Thing,
  across: Thing,
  bottom: number,
  shade: string,
  roll: (n: number) => number,
) {
  const put = (t: Thing, y: number) => {
    const x = left + ((SIDE - t.w) >> 1);
    g.rect(x + 1, y + t.h, t.w - 1, 1, shade);
    t.art(g, x, y, roll);
  };
  const top = TOP + 4,
    end = bottom - 2 - plant.h,
    more = [across, sideTable, first, plant, sideTable],
    between: Thing[] = [];
  let room = end - top - first.h;
  for (let i = 0; room >= more[i % more.length].h + 14; i++) {
    between.push(more[i % more.length]);
    room -= more[i % more.length].h;
  }
  const gap = room / (between.length + 1);
  let y = top + first.h + gap;
  put(first, top);
  for (const t of between) {
    put(t, Math.round(y));
    y += t.h + gap;
  }
  put(plant, end);
}

/** The room as an SVG, `W` cells wide and `cell` screen pixels a cell. `short`: the name where the sign has no room. */
export function pixelRoom(look: RoomLook & { short?: string }, seats: Seat[], W: number, cell: number): string {
  const paint = PAINT[look.colour],
    roll = dice(`${look.name}${look.kind}${look.colour}`),
    g = new Grid(),
    { at, sided, pitch, height: H } = pixelLayout(seats.length, W, look.kind === "board");
  const present = String(seats.filter((c) => c.state !== "idle" && c.state !== "done").length);
  // the wall: paper with a small pattern, a rail, a skirting board
  g.rect(0, 0, W, H, INK).rect(2, 2, W - 4, TOP - 2, paint.wall);
  const pattern = look.kind === "board" ? 0 : 1 + roll(3);
  if (pattern === 1) for (let x = 4 + roll(3); x < W - 2; x += 6) g.rect(x, 2, 1, TOP - 4, paint.light);
  else if (pattern === 2)
    for (let y = 4; y < TOP - 2; y += 5) for (let x = 4 + (y % 2) * 4; x < W - 3; x += 8) g.dot(x, y, paint.light);
  else if (pattern === 0)
    for (let x = 2; x < W - 2; x += 14) g.rect(x, 2, 1, TOP - 2, paint.dark).rect(x + 1, 2, 1, TOP - 2, paint.light);
  g.rect(2, TOP - 2, W - 4, 2, paint.dark).rect(2, TOP, W - 4, 1, INK);
  // the floor: boards of uneven lengths, or tiles
  const bottom = H - 2,
    tiled = look.kind === "server" || look.kind === "test";
  if (tiled) {
    g.rect(2, TOP + 1, W - 4, bottom - TOP - 1, "#8f8b84");
    for (let y = TOP + 1; y < bottom; y += 8)
      for (let x = 2; x < W - 2; x += 8)
        if (((x - 2) / 8 + (y - TOP - 1) / 8) % 2)
          g.rect(x, y, Math.min(8, W - 2 - x), Math.min(8, bottom - y), "#7f7b76");
  } else {
    const tones = ["#8a6a4b", "#866646", "#8f6f50", "#836345"];
    for (let y = TOP + 1, row = 0; y < bottom; y += 6, row++)
      for (let x = 2 - roll(40); x < W - 2;) {
        const w = 40 + roll(44),
          a = Math.max(2, x),
          b = Math.min(W - 2, x + w),
          h = Math.min(6, bottom - y);
        if (b > a) {
          g.rect(a, y, b - a, h, tones[roll(4)])
            .rect(a, y + h - 1, b - a, 1, "#775940")
            .rect(b - 1, y, 1, h, "#775940");
          if (h === 6 && b - a > 14 && !roll(3)) g.rect(a + 4 + roll(5), y + 2, 4, 1, "#795a3e");
        }
        x += w;
      }
  }
  // the carpet in the middle, with its border
  const cx = sided ? 2 + SIDE : 3,
    cw = W - cx * 2,
    cy = TOP + 12,
    ch = bottom - 3 - cy,
    gold = look.kind === "board";
  g.rect(cx, cy, cw, ch, paint.rugD)
    .rect(cx + 1, cy + 1, cw - 2, ch - 2, gold ? YELLOW : paint.dark)
    .rect(cx + 2, cy + 2, cw - 4, ch - 4, paint.rug);
  for (let i = 0; i < (cw * ch) / 190; i++) g.rect(cx + 4 + roll(cw - 10), cy + 4 + roll(ch - 8), 2, 1, paint.rugD);
  g.rect(2, TOP + 1, W - 4, 2, tiled ? "#6c6964" : "#64492f");
  // the sign, and beside it the number of those at work, on a slip of paper
  const fits = (n: string) =>
    spelled(n) &&
    widthOf(n) + widthOf(present) + 24 + (look.short && n !== look.short ? WALL[look.kind].w : 0) <= W - 4;
  let name = fits(look.name) || !look.short ? look.name : look.short,
    text = "";
  const own = spelled(name);
  if (own) {
    if (!fits(name)) {
      while (name.length > 1 && !fits(`${name}.`)) name = name.slice(0, -1);
      name = `${name.trim()}.`;
    }
  }
  const signW = own ? widthOf(name) + 8 : Math.min(W - 36, 8 + [...name].length * 8),
    slip = widthOf(present) + 6;
  g.rect(8, 2, 1, 2, INK)
    .rect(5 + signW - 5, 2, 1, 2, INK)
    .box(5, 4, signW, 13, look.kind === "board" ? "#7a4630" : "#6d4b35")
    .rect(6, 5, signW - 2, 1, look.kind === "board" ? "#b98d4d" : "#8c6548");
  if (own) write(g, 9, 8, name, WHITE);
  else text = `<text class="ox-text" x="9" y="14" font-size="8">${esc(name)}</text>`;
  g.rect(5 + signW + 2, 6, slip, 11, INK)
    .rect(5 + signW + 3, 7, slip - 2, 9, PAPER)
    .rect(5 + signW + 2 + (slip >> 1), 5, 1, 2, RED);
  write(g, 5 + signW + 5, 8, present, INK);
  // what hangs on the wall, in what's left of it
  const x = 5 + signW + slip + 3;
  const free = W - 5 - x,
    pieces = [WALL[look.kind], ...(look.kind === "general" ? [clock] : [])],
    wide = (list: Thing[]) => list.reduce((w, t) => w + t.w + 3, 0);
  let hung = pieces;
  while (hung.length && wide(hung) > free) hung = hung.slice(0, -1);
  if (!hung.length && clock.w + 3 <= free) hung = [clock];
  // (The room's own piece in the middle of what the books leave, all on one line.)
  const books = wide(hung) + wallBooks.w + 5 <= free;
  if (books) wallBooks.art(g, W - 5 - wallBooks.w, 4, roll);
  const span = free - (books ? wallBooks.w + 3 : 0),
    gap = (span - hung.reduce((w, t) => w + t.w, 0)) / (hung.length + 1);
  let hang = x + gap;
  for (const t of hung) {
    t.art(g, Math.round(hang), Math.round(10.5 - t.h / 2), roll);
    hang += t.w + gap;
  }
  // the ends of the board's tables (the tables themselves are drawn seat by seat)
  if (gold)
    for (const y of new Set(at.map((p) => p[1]))) {
      const xs = at.filter((p) => p[1] === y).map((p) => p[0]),
        off = Math.floor(14.5 - pitch / 2),
        end = xs[xs.length - 1] + off + Math.ceil(pitch) + 1;
      g.rect(xs[0] + off - 1, y + 11, end - xs[0] - off + 2, 12, INK);
    }
  // the furniture down both sides
  if (sided) {
    const [left, right] = SIDES[look.kind],
      shade = tiled ? "#6c6964" : "#64492f";
    column(g, 2, left, right, bottom, shade, roll);
    column(g, W - 2 - SIDE, right, left, bottom, shade, roll);
  }
  const ring = (() => {
    const c = new Grid();
    for (const [a, b, dx, dy] of [
      [-1, -2, 1, 1],
      [29, -2, -1, 1],
      [-1, 36, 1, -1],
      [29, 36, -1, -1],
    ])
      c.rect(dx > 0 ? a : a - 3, b, 4, 1, WHITE).rect(a, dy > 0 ? b : b - 3, 1, 4, WHITE);
    return c.out();
  })();
  const desks = at
    .map(([sx, sy], i) => {
      const c = seats[i],
        art = place(look.kind, paint, c, `${look.name}${i}`, pitch),
        where = `transform="translate(${sx} ${sy})"`;
      return c
        ? `<g ${where} class="of-desk" data-chat="${esc(c.id)}" tabindex="0" role="button" aria-haspopup="dialog" aria-label="${esc(c.label)}"><rect x="-1" y="-2" width="31" height="39" fill="transparent"/>${art}<g class="of-ring">${ring}</g></g>`
        : `<g ${where}>${art}</g>`;
    })
    .join("");
  return `<svg class="of-room ox-room" style="width:${W * cell}px" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">${g.out()}${text}${desks}</svg>`;
}
