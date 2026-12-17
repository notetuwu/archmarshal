// The pictures of a project's office (Office.tsx), as SVG text: a room with its wall, its furniture and its desks, and
// at each desk an employee seen from behind. Pixel art out of plain rectangles, so it's sharp at any size. One desk is
// drawn once and scaled; a room is laid out for the width it gets: fewer desks to a row and more rows in a narrow side
// bar, not everything smaller. The picture keeps its own night colours in every theme, like a photo.
import type { RoomColour, RoomKind } from "../../shared/office";

/** What an employee is doing. "done": finished since the person last looked at the chat. */
export type SeatState = "working" | "waiting" | "error" | "done" | "idle";
export interface Seat {
  id: string;
  state: SeatState;
  /** Read out for the desk, which is a button. */ label: string;
}
/** The board room (the chats the person started) has a look and a colour of its own, which no other room can be given. */
type Kind = RoomKind | "board";
export interface RoomLook {
  name: string;
  kind: Kind;
  colour: RoomColour | "gold";
}

interface Shades {
  accent: string;
  wall: [string, string];
  floor: [string, string, string];
  seam: string;
  rug: string;
  rugLine: string;
  box: string;
  desk: [string, string, string];
  screen: string;
  sleeve: string;
  sleeveDark: string;
}
const WOOD: Shades["desk"] = ["#a46c4c", "#e0a06c", "#6e4434"];
const shades = (h: number, s: number, accent: string, desk = WOOD): Shades => {
  const c = (sat: number, l: number) => `hsl(${h} ${Math.round(sat * s)}% ${l}%)`;
  return {
    accent,
    wall: [c(42, 34), c(42, 21)],
    floor: [c(26, 22), c(26, 19), c(26, 26)],
    seam: c(30, 13),
    rug: c(46, 23),
    rugLine: c(44, 35),
    box: c(54, 29),
    desk,
    screen: c(54, 18),
    sleeve: c(62, 65),
    sleeveDark: c(42, 46),
  };
};
const COLOURS: Record<RoomColour | "gold", Shades> = {
  gold: {
    accent: "#f0cd7a",
    wall: ["#5a3d2c", "#3a261d"],
    floor: ["#3a2c2a", "#332624", "#423230"],
    seam: "#231918",
    rug: "#5c2430",
    rugLine: "#c29a52",
    box: "#8a6528",
    desk: ["#6b3f2a", "#b97a4c", "#42251b"],
    screen: "#3d3120",
    sleeve: "#46536e",
    sleeveDark: "#323c52",
  },
  green: {
    accent: "#63dfb4",
    wall: ["#31786a", "#1c4a43"],
    floor: ["#28483f", "#22403a", "#2d4f46"],
    seam: "#18302c",
    rug: "#1e594b",
    rugLine: "#2f8069",
    box: "#1f6f58",
    desk: WOOD,
    screen: "#12483f",
    sleeve: "#5fd0a6",
    sleeveDark: "#3f9a7c",
  },
  violet: {
    accent: "#b998ff",
    wall: ["#63519a", "#43366f"],
    floor: ["#4c3550", "#432f49", "#573d58"],
    seam: "#33243c",
    rug: "#4d3673",
    rugLine: "#6d4fa3",
    box: "#573c8c",
    desk: ["#b0714f", "#e8a779", "#70443a"],
    screen: "#4a3484",
    sleeve: "#b48cf2",
    sleeveDark: "#8f69cf",
  },
  amber: {
    accent: "#e8b45f",
    wall: ["#8f5f45", "#5d4030"],
    floor: ["#553d31", "#4b352b", "#5f4536"],
    seam: "#35251f",
    rug: "#6a402c",
    rugLine: "#93603c",
    box: "#a35c34",
    desk: ["#8d4a37", "#dc945c", "#5a2f2a"],
    screen: "#4d3020",
    sleeve: "#e8a552",
    sleeveDark: "#b87c38",
  },
  blue: {
    accent: "#72b7fb",
    wall: ["#3c6d99", "#294d72"],
    floor: ["#303f58", "#2a3850", "#384a66"],
    seam: "#1d2a40",
    rug: "#1e4a70",
    rugLine: "#2f6c9c",
    box: "#285c8c",
    desk: ["#4c5c78", "#9dc1da", "#26334a"],
    screen: "#1f4f80",
    sleeve: "#7ba2ff",
    sleeveDark: "#5b7cc8",
  },
  rose: shades(342, 1, "#ff9ab5"),
  teal: shades(188, 1.1, "#6fdbe8", ["#47626e", "#9fd0d8", "#263c48"]),
  lime: shades(84, 0.9, "#c3dd6e"),
  slate: shades(220, 0.5, "#a9bbd8"),
};
export const accentOf = (c: RoomColour) => COLOURS[c].accent;

const HAIR = [
  ["#151a2c", "#2c3450"],
  ["#45262c", "#69403a"],
  ["#a54d31", "#f58d4b"],
  ["#b98032", "#edc069"],
  ["#3d1f34", "#643350"],
  ["#7d8798", "#b9c3d1"],
];
const SKIN = ["#d98d66", "#a8664a", "#efb48c", "#7d4a38"];
const SHIRTS: ([string, string] | null)[] = [
  null,
  null,
  null,
  ["#f08a48", "#bd6232"],
  ["#f0c455", "#bb9238"],
  ["#dfe5ee", "#a3adbd"],
];
/** An employee looks the same every time: from the chat's id. */
function looks(id: string) {
  let n = 7;
  for (const ch of id) n = (Math.imul(n, 31) + ch.charCodeAt(0)) >>> 0;
  // (Mixed once more, so neighbouring ids don't look alike.)
  n = Math.imul(n ^ (n >>> 15), 2654435761) >>> 0;
  return {
    hair: HAIR[n % HAIR.length],
    skin: SKIN[(n >>> 4) % SKIN.length],
    shirt: SHIRTS[(n >>> 8) % SHIRTS.length],
    long: (n >>> 12) % 3 === 0,
    beat: (n >>> 16) % 7,
  };
}

const r = (x: number, y: number, w: number, h: number, fill: string, more = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const p = (pts: string, fill: string) => `<polygon points="${pts}" fill="${fill}"/>`;
const g = (x: number, y: number, s: number, inner: string, more = "") =>
  `<g transform="translate(${x} ${y}) scale(${s})" ${more}>${inner}</g>`;
/** Round and slanted things are drawn smooth; everything else has hard edges. */
const soft = (inner: string) => `<g shape-rendering="auto">${inner}</g>`;
const each = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join("");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Moves: `kind` is one of the animations in office.css, `after` where in it this one starts. */
const moves = (kind: string, after: number, more = "") =>
  `class="of-${kind}" style="animation-delay:${-after}s;${more}"`;

// ---- What a screen shows (45 × 26, from -22.5,1.5), by the room's kind ----
const lines = (list: [number, number, string][]) =>
  list.map(([x, w, c], i) => r(-18 + x, 5 + i * 4, w, 2.2, c, moves("draw", i * 0.7))).join("");
const SCREEN: Record<Kind, (a: string) => string> = {
  board: (a) =>
    `<path d="M-18 21 L-9 15 L-2 18 L7 9 L16 6" fill="none" stroke="${a}" stroke-width="2.4" shape-rendering="auto"/>` +
    each(3, (i) => r(-18, 5 + i * 3.6, [15, 11, 13][i], 1.8, "#d5c9ae", moves("draw", i * 0.9))),
  general: (a) =>
    r(-18, 5, 20, 2.6, a) +
    each(3, (i) => r(-18, 10.5 + i * 4.2, [34, 28, 32][i], 2, "#d5deec", moves("draw", i * 0.9))),
  code: (a) =>
    lines([
      [0, 12, a],
      [4, 20, "#dbe7f5"],
      [4, 11, "#e8b45f"],
      [8, 18, a],
      [4, 8, "#7fb6f0"],
    ]),
  design: () =>
    `<g class="of-float">${p("-11,5 -4,8.5 -11,12 -18,8.5", "#e3e6ff")}${p("-18,8.5 -11,12 -11,21 -18,17.5", "#bd98ff")}${p("-4,8.5 -11,12 -11,21 -4,17.5", "#8f68dc")}</g>` +
    ["#b998ff", "#f2b56b", "#5fb3a0", "#6f90d8", "#e0708c"].map((c, i) => r(7, 5 + i * 3.6, 8, 2.8, c)).join(""),
  writing: (a) =>
    r(-13, 3.5, 26, 24, "#eef0f4") +
    r(-10, 6.5, 12, 2.4, a) +
    each(4, (i) => r(-10, 11.5 + i * 3.6, [20, 17, 20, 11][i], 1.6, "#8590a5", moves("draw", i * 0.8))),
  data: (a) =>
    each(6, (i) => {
      const h = [7, 12, 9, 16, 13, 19][i];
      return r(-17 + i * 6, 25 - h, 4, h, i === 5 ? "#f0c67e" : a, moves("grow", i * 0.5));
    }),
  test: (a) =>
    r(-18, 5, 34, 2.6, a, 'opacity=".7"') +
    each(
      3,
      (i) =>
        r(-17, 10.2 + i * 5.2, 3.2, 3.2, "#e6f3ff") +
        r(-11, 10.7 + i * 5.2, [13, 17, 21][i], 2.4, a, moves("draw", i * 1.1)),
    ),
  server: (a) =>
    r(-18, 5, 2.4, 2.4, a) +
    r(-14, 5, 17, 2.2, "#dbe7f5", moves("draw", 0)) +
    each(3, (i) => r(-18, 10 + i * 4, [26, 32, 14][i], 2, i === 2 ? a : "#74849c", moves("draw", 1 + i * 0.8))) +
    r(-2, 18, 4, 2.4, a, moves("led", 0)),
  mail: (a) =>
    r(-14, 5, 28, 18, "#eef0f4") +
    `<path d="M-14 5 L0 16 L14 5" fill="none" stroke="${a}" stroke-width="2.4" shape-rendering="auto"/>`,
  maps: (a) =>
    p("-22,8 -12,3 -4,8 4,4 4,14 -6,20 -14,16 -22,20", "#5d9c74") +
    p("8,14 16,9 22,12 22,27 12,27 6,21", "#5d9c74") +
    `<path d="M-14 12 L-4 13 L3 19 L13 16" fill="none" stroke="#fff" stroke-width="1.6" stroke-dasharray="2.4 1.8" shape-rendering="auto"/>` +
    `<g class="of-float">${r(10, 7, 6, 6, "#ff7a6b") + r(12, 13, 2, 3, "#ff7a6b")}</g>` +
    r(-16, 10.5, 4, 4, a),
  sound: (a) =>
    [5, 11, 17, 9, 4, 13, 19, 12, 6, 10, 15, 7]
      .map((h, i) => r(-18 + i * 3, 14 - h / 2, 2, h, a, moves("wave", i * 0.23)))
      .join(""),
};
const ERROR_SCREEN = p(
  "-6,7 -3.5,7 0,11 3.5,7 6,7 6,9 2.5,14 6,19 6,21 3.5,21 0,17 -3.5,21 -6,21 -6,19 -2.5,14 -6,9",
  "#ffd0d0",
);
const WAIT_SCREEN =
  r(-15, 5, 30, 12, "#0a1120", 'opacity=".55"') +
  r(-12, 8, 18, 2.2, "#ffe0a0") +
  r(-12, 12, 11, 2.2, "#ffe0a0", 'opacity=".6"') +
  r(-11, 20, 10, 4, "#ffc14d") +
  r(2, 20, 10, 4, "#8a7550");
const DONE_SCREEN = p("-8,14 -5,11 -1.5,14.5 6,7 9,10 -1.5,20.5", "#6cc890");

// ---- One desk: 0,0 is the middle of the monitor's top edge; 92 wide, 103 high ----
function station(kind: Kind, d: Shades, seat: Seat | undefined, ids: string): string {
  const st = seat?.state,
    here = st === "working" || st === "waiting" || st === "error",
    lit = here || st === "done";
  const screen = st === "error" ? "#7d2532" : st === "waiting" ? "#6b4f22" : st === "done" ? "#163a2e" : d.screen;
  const glow = st === "error" ? "#ff6b6b" : st === "waiting" ? "#ffc14d" : d.accent;
  let s = "";
  // (the light it throws, and its shadow on the rug)
  if (here) s += soft(`<ellipse cx="0" cy="38" rx="64" ry="52" fill="url(#${ids}-${st})"/>`);
  s += soft(`<ellipse cx="0" cy="86" rx="40" ry="16" fill="#070b16" opacity=".28"/>`);
  // the desk: legs, the dark under it, the top (the board sits at one long table, drawn with its room)
  const bare = s.length;
  s += r(-39, 70, 7, 12, "#0a0f1d") + r(33, 70, 7, 12, "#0a0f1d") + r(-45, 61, 90, 11, "#0a0f1d");
  s +=
    r(-46, 23, 92, 35, d.desk[0]) +
    r(-46, 23, 92, 3, d.desk[1]) +
    r(-46, 54, 92, 3.5, d.desk[1]) +
    r(-46, 57.5, 92, 4.5, d.desk[2]);
  s += r(-28, 33, 57, 21, "#27354a") + r(-23, 31, 46, 8, "#172235") + r(-11, 35, 22, 2.6, "#4b5b72");
  if (kind === "board")
    s =
      s.slice(0, bare) + r(-28, 33, 57, 21, "#2a1a16") + r(-23, 31, 46, 8, "#1b1114") + r(-11, 35, 22, 2.6, "#8a6a3c");
  // what lies on it (nothing on a desk that's nobody's)
  if (kind === "sound") {
    for (const x of [-44, 27])
      s +=
        r(x, 14, 16, 27, "#141d2f") +
        r(x, 12, 16, 3, "#40506a") +
        soft(
          [21, 32]
            .map(
              (y) =>
                `<circle cx="${x + 8}" cy="${y}" r="4.6" fill="#0a0f1a"/><circle cx="${x + 8}" cy="${y}" r="2.7" fill="none" stroke="#d9a653" stroke-width="1.5"/>`,
            )
            .join(""),
        );
    s +=
      r(-44, 43.5, 27, 10, "#d9f0f4") + each(8, (i) => r(-41.5 + i * 3.1, 43.5, 1, i % 3 === 2 ? 10 : 6.5, "#5c7d90"));
  } else if (seat) {
    s += r(-43, 29.5, 13.5, 17, "#f3d7a2") + r(-41, 33.5, 9, 1.6, "#a98255") + r(-41, 38, 6.5, 1.6, "#a98255");
    s +=
      r(39, 35.5, 3.5, 6, "#f7cf9b") +
      r(31, 33, 9.5, 10, "#ef9a62") +
      r(31, 33, 2, 10, "#f7cf9b") +
      r(32, 33.5, 7.5, 3, "#632a22");
  }
  // keyboard, mouse, monitor
  s +=
    r(-18, 41, 36, 11, "#0f1728") +
    each(3, (i) => r(-15.5, 42.8 + i * 2.8, 31, 1.7, "#58677d")) +
    r(21, 42, 6, 7.5, "#93a1b5");
  s +=
    r(-24.5, -1, 49, 33, "#0b1222") +
    r(-24.5, -1.5, 49, 1.5, "#3b4960") +
    r(-22.5, 1.5, 45, 26, lit ? screen : "#15203a");
  if (lit)
    s +=
      r(-22.5, 1.5, 45, 1, glow, 'opacity=".55"') +
      r(-22.5, 1.5, 1, 26, glow, 'opacity=".35"') +
      (st === "error"
        ? ERROR_SCREEN
        : st === "waiting"
          ? WAIT_SCREEN
          : st === "done"
            ? DONE_SCREEN
            : SCREEN[kind](d.accent));
  else s += p("3,1.5 8,1.5 -10,27.5 -15,27.5", "#24314c") + p("11,1.5 13,1.5 -5,27.5 -7,27.5", "#24314c");
  s += r(-19, 29, 2, 1.6, lit ? glow : "#33415a");
  // the chair's foot
  s +=
    r(-4, 90, 8, 6, "#070c17") +
    r(-18, 94, 36, 4, "#070c17") +
    r(-18, 98, 5, 4.5, "#151c2b") +
    r(13, 98, 5, 4.5, "#151c2b");
  const leather = kind === "board";
  if (leather && !here) {
    s +=
      r(-18, 54, 36, 5, "#1a0f10") +
      r(-21, 58, 42, 33, "#1a0f10") +
      r(-16, 56, 32, 4, "#7d3b36") +
      r(-18, 60, 36, 28, "#63292a") +
      r(-18, 60, 36, 2.4, "#94504a") +
      [-9, 0, 9].map((x) => r(x - 1, 68, 2, 2, "#d9b36a") + r(x - 1, 77, 2, 2, "#d9b36a")).join("");
  } else if (!here || !seat) {
    // nobody in: the chair pushed up to the desk
    s +=
      r(-17, 58, 34, 12, "#2d394c") +
      r(-20, 68, 40, 22, "#0a101d") +
      r(-17, 60, 34, 27, "#2f3c50") +
      r(-14, 67, 28, 2.4, "#53637a") +
      r(-17, 84, 34, 3, "#232e40");
  } else {
    const {
        hair: [hair, shine],
        skin,
        shirt,
        long,
        beat,
      } = looks(seat.id),
      sl = shirt?.[0] || d.sleeve,
      sd = shirt?.[1] || d.sleeveDark;
    // (m: -1 the left arm, 1 the right; drawn as the left one, turned over for the right)
    const arm = (m: -1 | 1, how: "type" | "up" | "head") => {
      const X = (x: number, w: number) => (m < 0 ? x : -x - w);
      const q = (pts: string) =>
        p(
          m < 0
            ? pts
            : pts
                .split(" ")
                .map((a) => {
                  const [x, y] = a.split(",");
                  return `${-Number(x)},${y}`;
                })
                .join(" "),
          sl,
        );
      if (how === "up")
        return (
          r(X(-24, 6), 30, 6, 36, sl) +
          r(X(-24, 6), 22, 6, 9, skin) +
          r(X(-23, 4), 19, 4, 3, skin) +
          q("-18,60 -10,62 -10,70 -24,66")
        );
      if (how === "head")
        return (
          q("-14,60 -26,52 -26,45 -20,45 -12,55") + q("-26,45 -17,33 -12,36 -19,47") + r(X(-16, 7), 31, 7, 6, skin)
        );
      return (
        `<g class="${st === "working" ? (m < 0 ? "of-typeL" : "of-typeR") : ""}">${r(X(-23.5, 5.5), 43, 5.5, 8, skin)}</g>` +
        q("-23.5,50 -18,50 -14,62 -14,68 -17,68 -17,76 -20,76 -20,67 -23.5,67")
      );
    };
    const hands =
      st === "error" ? arm(-1, "head") + arm(1, "head") : arm(-1, "type") + arm(1, st === "waiting" ? "up" : "type");
    // shoulders, then the head from behind with its headphones
    s += p("-17,61 -9,58 9,58 17,61 18,71 -18,71", sd) + (st === "error" ? "" : hands);
    let h =
      r(-10, 30, 20, 4, shine) +
      r(-13, 33, 26, 6, shine) +
      r(-13, 37, 26, 20, hair) +
      r(-10, 56, 20, 4, hair) +
      r(-11, 41, 6, 1.8, shine) +
      r(5, 41, 6, 1.8, shine);
    h += long
      ? r(-11, 58, 22, 10, hair) + r(-7, 67, 14, 2.5, hair)
      : r(-6.5, 59, 13, 8.5, hair) + r(-5.5, 57.2, 11, 2.8, sl);
    h +=
      r(-15.5, 36.6, 31, 3, "#0d1220") +
      r(-16.5, 41, 5.5, 13.5, "#0d1220") +
      r(11, 41, 5.5, 13.5, "#0d1220") +
      r(-17, 43, 4, 9, d.accent) +
      r(13, 43, 4, 9, d.accent);
    s += `<g ${st === "working" ? moves("nod", beat * 0.6) : ""}>${h}</g>` + (st === "error" ? hands : "");
    // the chair's back, in front of them
    s +=
      r(-19.5, 71, 39, 21, "#0a101d") +
      r(-17, 69, 34, 3, "#0a101d") +
      (leather
        ? r(-16, 69, 32, 20, "#63292a") +
          r(-16, 69, 32, 2.4, "#94504a") +
          [-9, 0, 9].map((x) => r(x - 1, 75, 2, 2, "#d9b36a") + r(x - 1, 82, 2, 2, "#d9b36a")).join("")
        : r(-14, 70, 28, 18, "#2c3a4d") +
          r(-14, 69.5, 28, 2.4, d.accent, 'opacity=".75"') +
          r(-7, 76, 14, 2.6, "#0e1524") +
          r(-3, 82.5, 6, 2.2, "#60718a"));
  }
  // who needs the person: a bubble above the desk
  if (st === "waiting" || st === "error") {
    s +=
      `<g class="of-hop">${r(19, -17, 22, 20, "#0a101d") + r(20.5, -19, 19, 24, "#0a101d") + p("22,3 30,3 22,10", "#0a101d") + r(21, -15, 18, 16, glow) + r(22.5, -17, 15, 20, glow)}` +
      (st === "waiting"
        ? r(26, -14, 8, 2.8, "#33200a") +
          r(31.6, -12, 2.8, 5, "#33200a") +
          r(28.6, -8.4, 4, 2.8, "#33200a") +
          r(28.6, -7, 2.8, 3.4, "#33200a") +
          r(28.6, -2.2, 2.8, 2.8, "#33200a")
        : r(28.4, -14, 3.4, 9.4, "#3a0d12") + r(28.4, -2.8, 3.4, 3.2, "#3a0d12")) +
      `</g>`;
  }
  return s;
}

// ---- The furniture. A wall piece is 142 × 31; a side piece stands in a column 36 wide, and says how high it is. ----
const picture = (w: number, h: number) =>
  r(0, 0, w, h, "#3a2638") +
  r(1, 1, w - 2, h - 2, "#d9a878") +
  r(3, 3, w - 6, h - 6, "#8f74c8") +
  r(w * 0.27, h * 0.22, w * 0.17, h * 0.24, "#ffcf7d") +
  `<svg x="3" y="3" width="${w - 6}" height="${h - 6}" viewBox="0 0 32 20" preserveAspectRatio="none" shape-rendering="auto">${p("9,20 20,6 32,18 32,20", "#594590") + p("0,20 0,15 7,10 16,18 25,11 32,16 32,20", "#3d2e5e")}</svg>`;
const swatches = (cols: number, w: number, h: number, list: string[], pin = false) =>
  list
    .map((c, i) => {
      const x = (i % cols) * (w + 3),
        y = Math.floor(i / cols) * (h + 2.5);
      return r(x, y, w, h, c) + (pin ? r(x + w / 2 - 1, y + 1.5, 2, 2, "#fff") : "");
    })
    .join("");
const frames = (d: Shades, inner: (i: number) => string) =>
  each(4, (i) =>
    g(
      i * 36,
      1.5,
      1,
      r(0, 0, 34, 28.5, "#101c30") + r(2, 2, 30, 23.5, d.screen) + r(2, 2, 30, 1, d.accent, 'opacity=".4"') + inner(i),
    ),
  );
const board = (d: Shades, inner: string) => r(0, 1, 142, 29, "#0e1a2a") + r(2, 3, 138, 25, d.screen) + inner;
type Dot = [number, number, string];

const WALL: Record<Kind, (d: Shades) => string> = {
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
/** A shelf of books, 80 × 29, at the wall's right end. */
const shelf =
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

interface Piece {
  h: number;
  art: string;
}
const plant: Piece = {
  h: 43,
  art:
    r(3, 36, 31, 7, "#0b1120", 'opacity=".6"') +
    soft(
      p("0,13 11,17 18,29 5,26", "#1d6b5c") +
        p("1,22 12,23 19,30 6,30", "#4f9f68") +
        p("15,0 21,8 20,20 17,28 9,10", "#3c9270") +
        p("9,8 15,13 18,27 12,22", "#6cc988") +
        p("32,7 31,18 18,28 22,14", "#43b783") +
        p("22,14 32,7 20,24", "#5bcf94") +
        p("34,20 30,28 19,30 25,21", "#2a7a56"),
    ) +
    r(5, 29, 23, 3, "#f2ab6b") +
    r(7, 32, 19, 9, "#d5824f") +
    r(20, 32, 6, 9, "#97492f") +
    r(7, 32, 2, 9, "#b76843"),
};
const coffee: Piece = {
  h: 20,
  art:
    r(3, 2, 28, 18, "#0a1120") +
    r(5.5, 3, 23, 11.5, "#a06c50") +
    r(21, 4, 3, 4, "#f7cf9b") +
    r(14, 0, 8, 8.5, "#ef9a62") +
    r(14.5, 0.5, 7, 2.4, "#632a22"),
};
const easel: Piece = {
  h: 55,
  art: g(
    -1,
    0,
    1,
    r(17, 0, 4, 12, "#cf9a66") +
      r(6, 38, 4, 17, "#b97c50") +
      r(29, 38, 4, 17, "#b97c50") +
      g(0, 8, 1, picture(38, 27)) +
      r(0, 35, 39, 4, "#e6b170"),
  ),
};
const palette: Piece = {
  h: 55,
  art: g(
    3,
    0,
    1,
    r(0, 44, 30, 11, "#5e3c3c") +
      r(0, 0, 30, 44, "#9a6348") +
      g(
        2.5,
        3.5,
        1,
        swatches(2, 10, 7.4, ["#ffc88a", "#c795c2", "#ffd35f", "#d05c73", "#78a9d4", "#7cb494", "#ecdccb", "#46303f"]),
      ),
  ),
};
const rack: Piece = {
  h: 62,
  art: g(
    3,
    0,
    1,
    r(0, 0, 29, 62, "#0c1426") +
      r(1.5, 1.5, 26, 7, "#4c5a72") +
      r(1.5, 8.5, 26, 51, "#2a374c") +
      each(
        6,
        (i) =>
          r(3.5, 12 + i * 7.2, 21, 5, "#0c1426") +
          r(5, 13.7 + i * 7.2, 11, 1.5, "#33415a") +
          r(19, 13 + i * 7.2, 3.4, 3, i % 3 === 0 ? "#f5c173" : "#72b7fb", moves("led", i * 0.47)),
      ) +
      r(3.5, 55.5, 21, 2, "#40506a"),
  ),
};
const speaker: Piece = {
  h: 41,
  art: g(
    6,
    0,
    1,
    r(0, 0, 23, 41, "#1b273c") +
      r(0, 0, 23, 4, "#40506a") +
      r(0, 38, 23, 3, "#0e1627") +
      soft(
        `<circle cx="11.5" cy="12" r="6.6" fill="#0a0f1a"/><circle cx="11.5" cy="12" r="4" fill="none" stroke="#d9a653" stroke-width="2"/><circle cx="11.5" cy="27" r="8" fill="#0a0f1a"/><circle cx="11.5" cy="27" r="5" fill="none" stroke="#d9a653" stroke-width="2"/>`,
      ),
  ),
};
const books: Piece = {
  h: 58,
  art: g(
    3,
    0,
    1,
    r(0, 0, 30, 58, "#70452f") +
      each(
        3,
        (i) =>
          r(2.5, 3 + i * 18, 25, 15, "#22161a") +
          each(5, (j) => {
            const h = [12, 10, 13, 9, 12][(i * 2 + j) % 5];
            return r(
              3.5 + j * 4.6,
              18 + i * 18 - h,
              3.8,
              h,
              ["#b9606c", "#6fa98c", "#5580b4", "#d9b679", "#8d70ba"][(i + j) % 5],
            );
          }),
      ),
  ),
};
const cabinet: Piece = {
  h: 50,
  art: g(
    4,
    0,
    1,
    r(0, 0, 27, 50, "#1a2436") +
      each(
        3,
        (i) =>
          r(2, 3 + i * 15.6, 23, 13.6, "#5c6c86") +
          r(2, 3 + i * 15.6, 23, 1.5, "#7d8da8") +
          r(9, 8.5 + i * 15.6, 9, 2.4, "#222e44"),
      ),
  ),
};
const letterbox: Piece = {
  h: 48,
  art: g(
    5,
    0,
    1,
    r(10, 28, 6, 20, "#3a2a2e") +
      r(0, 4, 26, 25, "#b5473f") +
      r(2, 0, 22, 5, "#cf5d50") +
      r(5, 11, 16, 3, "#3b1316") +
      r(9, 7, 11, 6, "#eee7da") +
      r(6, 19, 14, 5, "#e9c46a"),
  ),
};
const globe: Piece = {
  h: 46,
  art: g(
    2,
    0,
    1,
    soft(
      `<circle cx="16" cy="16" r="15" fill="none" stroke="#c98a60" stroke-width="2"/><circle cx="16" cy="16" r="12" fill="#3f7fb0"/>` +
        p("8,9 15,6 18,11 13,15 9,14", "#6fb389") +
        p("17,15 25,13 26,20 20,25 16,20", "#6fb389"),
    ) +
      r(14, 31, 4, 8, "#a06c50") +
      r(6, 39, 20, 4, "#7d4f39") +
      r(4, 43, 24, 3, "#5a3a2c"),
  ),
};
const trophies: Piece = {
  h: 56,
  art: g(
    3,
    0,
    1,
    r(0, 0, 30, 56, "#4a3022") +
      each(
        2,
        (i) =>
          r(2.5, 3 + i * 19, 25, 16, "#1b1114") +
          r(10, 6 + i * 19, 10, 6, "#f0cd7a") +
          r(8, 7 + i * 19, 14, 2, "#c29a52") +
          r(14, 12 + i * 19, 2, 3, "#c29a52") +
          r(11, 15 + i * 19, 8, 3, "#8a6528"),
      ) +
      r(2.5, 41, 25, 12, "#5f402d") +
      r(13, 46, 4, 2, "#d9b36a"),
  ),
};
/** What stands at the left and at the right of the desks. */
const SIDES: Record<Kind, [Piece, Piece]> = {
  board: [trophies, globe],
  general: [plant, cabinet],
  code: [plant, rack],
  design: [easel, palette],
  writing: [books, cabinet],
  data: [cabinet, books],
  test: [rack, plant],
  server: [rack, rack],
  mail: [letterbox, cabinet],
  maps: [globe, books],
  sound: [speaker, speaker],
};
/** A column of furniture: its piece at the top and a plant at the bottom; a long room has more between them (what
 *  stands across the room, a small table, the piece again), spread evenly. */
function column(x: number, first: Piece, across: Piece, floor: number): string {
  const top = 50,
    end = floor - 5 - plant.h,
    more = [across, coffee, first, plant, coffee],
    between: Piece[] = [];
  let left = end - top - first.h - 8;
  for (let i = 0; left >= more[i % more.length].h + 22; i++) {
    between.push(more[i % more.length]);
    left -= more[i % more.length].h + 22;
  }
  const gap = between.length ? 22 + left / (between.length + 1) : 0;
  let o = first.h + top <= end + 4 ? g(x, top, 1, first.art) : "",
    y = top + first.h + gap;
  for (const piece of between) {
    o += g(x, Math.round(y), 1, piece.art);
    y += piece.h + gap;
  }
  return o + g(x, end, 1, plant.art);
}

// ---- A room ----
/** How wide a room is in its own units when it's shown `px` pixels wide: the screenshot's 389 from about 320 pixels
 *  on (it grows from there), less in a narrower place, down to what two big desks and the furniture need. */
export const unitsFor = (px: number) => Math.round(Math.max(296, Math.min(389, px / 0.82)));

/** How big desks can be, the biggest first. */
export const SIZES = [1, 0.8, 0.62, 0.54];
/** The biggest desks with which rooms for so many chats each fit into `height` (in the rooms' units, with `gap` between
 *  them); when none do, a size that's still easy to make out, and the rooms scroll. */
export function sizeFor(counts: number[], width: number, height: number, gap: number): number {
  return SIZES.find((s) => counts.reduce((sum, n) => sum + layout(n, width, s).height + gap, 0) <= height) ?? 0.62;
}
/** Where the desks stand, for so many chats: one row of big ones where they fit in one, else rows of desks of `size`. A row is
 *  filled up with empty desks, but for the board (`exact`): that has a seat for each chat and no more, in the middle. */
export function layout(
  n: number,
  width: number,
  size: number,
  exact = false,
): { at: [number, number][]; s: number; height: number } {
  const inner = width - 99,
    fits = (s: number) => Math.max(1, Math.floor((inner + 5) / (97 * s)));
  const s = n <= fits(1) ? 1 : size;
  const cols = fits(s),
    rows = Math.max(1, Math.ceil(n / cols)),
    pitch = inner / cols,
    wall = s > 0.7 ? 53 : 49;
  // (A room is never lower than its furniture: a lone row of small desks then stands in the middle of the floor.)
  const need = Math.round(wall + rows * 106 * s + 15),
    height = Math.max(174, need),
    top = wall + (height - need) * 0.45;
  const places = exact ? Math.max(1, n) : cols * rows,
    inRow = (i: number) => Math.min(cols, places - Math.floor(i / cols) * cols);
  const at = Array.from({ length: places }, (_, i): [number, number] => [
    width / 2 + ((i % cols) - (inRow(i) - 1) / 2) * pitch,
    top + Math.floor(i / cols) * 106 * s,
  ]);
  return { at, s, height };
}

/** The room as an SVG. `ids`: a prefix no other picture on the page has. `text`: how wide words are at a font size. */
export function roomSvg(
  look: RoomLook,
  seats: Seat[],
  W: number,
  size: number,
  ids: string,
  text: (words: string, size: number) => number,
): string {
  const d = COLOURS[look.colour],
    { at, s, height: H } = layout(seats.length, W, size, look.kind === "board"),
    floor = H - 9.5;
  const present = seats.filter((c) => c.state !== "idle" && c.state !== "done").length;
  const fade = (id: string, c: string, o: number) =>
    `<radialGradient id="${ids}-${id}"><stop stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  let o =
    `<defs><linearGradient id="${ids}-wall" x2="0" y2="1"><stop stop-color="${d.wall[0]}"/><stop offset="1" stop-color="${d.wall[1]}"/></linearGradient>` +
    `<linearGradient id="${ids}-shade" x2="0" y2="1"><stop stop-color="#050914" stop-opacity=".85"/><stop offset="1" stop-color="#050914" stop-opacity="0"/></linearGradient>` +
    fade("working", d.accent, 0.34) +
    fade("waiting", "#ffc14d", 0.34) +
    fade("error", "#ff6b6b", 0.34) +
    fade("lamp", d.accent, 0.32) +
    `<clipPath id="${ids}-in"><rect x="6" y="4" width="${W - 12}" height="${floor - 3.5}"/></clipPath></defs>`;
  o += r(0, 4, W, H - 4, "#111a27") + `<g clip-path="url(#${ids}-in)">`;
  // the floor's planks, the rug
  for (let row = 0, y = 43; y < floor; row++, y += 14.4) {
    o += r(6, y, W - 12, 14.6, d.floor[row % 3]);
    for (let k = 0; k < 5; k++) {
      const x = 6 + ((k * 87 + row * 53) % W);
      o += r(x, y, 40, 14.4, d.floor[(row + k + 1) % 3], 'opacity=".6"') + r(x, y, 1, 14.4, d.seam);
    }
    o += r(6, y, W - 12, 1, d.seam);
  }
  const rugH = floor - 93.5;
  o +=
    r(46, 69, W - 91, rugH + 7, "#080c18", 'opacity=".3"') +
    r(50, 72, W - 99, rugH, d.rugLine) +
    r(51.2, 73.2, W - 101.4, rugH - 2.4, d.rug) +
    each(Math.floor((rugH - 8) / 14.4), (i) => r(51.2, 87 + i * 14.4, W - 101.4, 0.8, d.seam, 'opacity=".35"'));
  // the wall at the back; the name plate takes what its name needs, and what hangs on the wall shares the rest
  o +=
    r(6, 4, W - 12, 39, `url(#${ids}-wall)`) +
    soft([0.22, 0.78].map((x) => `<ellipse cx="${W * x}" cy="4" rx="80" ry="30" fill="url(#${ids}-lamp)"/>`).join(""));
  const boxW = Math.max(26, text(String(present), 19) + 15),
    most = W - 50 - boxW;
  let name = look.name;
  if (text(name, 19) > most) {
    while (name.length > 1 && text(`${name}…`, 19) > most) name = name.slice(0, -1);
    name = `${name.trimEnd()}…`;
  }
  const plate = Math.max(76, text(name, 19) + boxW + 24),
    from = 11 + plate + 9,
    free = W - 14 - from;
  if (free >= 142 + 88) o += g(from, 9, 1, WALL[look.kind](d)) + g(W - 95.5, 12, 1, shelf);
  else if (free >= 78) {
    const k = Math.min(1, free / 142);
    o += g(from + (free - 142 * k) / 2, 9 + 15.5 * (1 - k), k, WALL[look.kind](d));
  }
  const [left, right] = SIDES[look.kind];
  o +=
    r(6, 42, W - 12, 1.2, d.accent, 'opacity=".6"') +
    r(6, 43.2, W - 12, 13, `url(#${ids}-shade)`) +
    column(9, left, right, floor) +
    column(W - 45, right, left, floor) +
    `</g>`;
  // the frame, the name plate
  const mark = Math.round(W * 0.165),
    foot = Math.round(W * 0.13);
  o +=
    r(0, 1, W, 3, "#5a687d") +
    r(0, 4, W, 1, "#2b3749") +
    r(W * 0.136, 1, mark, 3, d.accent) +
    r(W * 0.864 - mark, 1, mark, 3, d.accent) +
    r(0, 5, 2.5, floor - 4, "#0d1420") +
    r(2.5, 5, 3.5, floor - 4, "#3e4d62") +
    r(W - 6, 5, 3.5, floor - 4, "#3e4d62") +
    r(W - 2.5, 5, 2.5, floor - 4, "#0d1420") +
    r(0, floor, W, 8.5, "#2a374a") +
    r(0, floor, W, 2.5, "#4b596e") +
    r(13, floor, foot, 1.8, d.accent) +
    r(W - 13 - foot, floor, foot, 1.8, d.accent) +
    r(0, H - 1.5, W, 1.5, "#070b14");
  o +=
    r(15, 7, plate - 4, 33, "#050b18") +
    r(11, 7, 4, 33, d.accent) +
    r(7.5 + plate - boxW, 10.5, boxW, 26, d.box) +
    `<text x="21" y="30.3" font-size="19">${esc(name)}</text><text x="${7.5 + plate - boxW / 2}" y="30.3" font-size="19" text-anchor="middle">${present}</text>`;
  // the board's long tables, one to a row of seats
  if (look.kind === "board")
    for (const y of new Set(at.map((a) => a[1]))) {
      const xs = at.filter((a) => a[1] === y).map((a) => a[0]),
        x = xs[0] - 46 * s,
        w = xs[xs.length - 1] - xs[0] + 92 * s,
        t = (dy: number, h: number, c: string, inset = 0) => r(x + inset, y + dy * s, w - inset * 2, h * s, c);
      o +=
        soft(`<ellipse cx="${W / 2}" cy="${y + 78 * s}" rx="${w / 2}" ry="${12 * s}" fill="#070b16" opacity=".35"/>`) +
        t(61, 11, "#140b0c", 3) +
        r(x + 8 * s, y + 70 * s, 12 * s, 12 * s, "#140b0c") +
        r(x + w - 20 * s, y + 70 * s, 12 * s, 12 * s, "#140b0c") +
        t(23, 35, d.desk[0]) +
        t(23, 3, d.desk[1]) +
        t(54, 3.5, d.desk[1]) +
        t(57.5, 4.5, d.desk[2]) +
        t(60.5, 1.5, "#c29a52");
    }
  // the desks, the back row first
  o += at
    .map(([x, y], i) => {
      const c = seats[i],
        art = station(look.kind, d, c, ids);
      if (!c) return g(x, y, s, art);
      return g(
        x,
        y,
        s,
        `${r(-48, -4, 96, 108, "transparent")}${art}<g class="of-ring" fill="none" stroke="#fff" stroke-width="${(2 / Math.sqrt(s)).toFixed(2)}"><path d="M-48 4V-5H-39M39 -5H48V4M48 95V104H39M-39 104H-48V95"/></g>`,
        `class="of-desk" data-chat="${esc(c.id)}" tabindex="0" role="button" aria-haspopup="dialog" aria-label="${esc(c.label)}"`,
      );
    })
    .join("");
  return `<svg class="of-room" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">${o}</svg>`;
}
