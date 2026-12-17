// The rooms' colours as shades of wall, floor, rug and desk, and how an employee looks (hair, skin, shirt), the same
// every time for the same chat.
import type { RoomColour } from "../../../shared/office";
import type { Shades } from "./types";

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
export const COLOURS: Record<RoomColour | "gold", Shades> = {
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

export const HAIR = [
  ["#151a2c", "#2c3450"],
  ["#45262c", "#69403a"],
  ["#a54d31", "#f58d4b"],
  ["#b98032", "#edc069"],
  ["#3d1f34", "#643350"],
  ["#7d8798", "#b9c3d1"],
];
export const SKIN = ["#d98d66", "#a8664a", "#efb48c", "#7d4a38"];
const SHIRTS: ([string, string] | null)[] = [
  null,
  null,
  null,
  ["#f08a48", "#bd6232"],
  ["#f0c455", "#bb9238"],
  ["#dfe5ee", "#a3adbd"],
];
/** An employee looks the same every time: from the chat's id. */
export function looks(id: string) {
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
