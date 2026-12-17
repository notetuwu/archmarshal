// How people differ: hair, skin and clothes colours, their shoulders, sleeves and raised arms, and the small things
// on their desks.
import { BLUE, DARK, GREEN, INK, LEAF, LEAF2, PAPER, POT, RED, SKY, WHITE, WOOD_D, YELLOW } from "./palette";

export const HAIR = [
  ["#3a2c2a", "#54403a", "#2b2022"],
  ["#6b452f", "#885c3e", "#523322"],
  ["#a5693a", "#c2854c", "#82502c"],
  ["#c4a05a", "#dabb77", "#a08042"],
  ["#2e2b33", "#45414d", "#211f26"],
  ["#97928c", "#b4afa7", "#77736f"],
  ["#8a3f2e", "#a9543c", "#6b2f24"],
];
export const SKINS = [
  ["#d9a27c", "#b98262"],
  ["#b57a55", "#956143"],
  ["#84553b", "#6a422e"],
  ["#e6bc99", "#c79a78"],
  ["#5f3d2d", "#4b2f23"],
];
export const CLOTHES = [
  "#a8503f",
  "#54708a",
  "#c39a45",
  "#5d7a55",
  "#8b6a8e",
  "#c7bda6",
  "#4a4a55",
  "#b5764a",
  "#3f6f6c",
];
export const darker: Record<string, string> = {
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
export const SHOULDERS = [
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
export const SLEEVE = ["occo", "occc", "occc", "occc", ".occ"],
  HAND = [".oo.", "osso", "osso"],
  ATHEAD = ["..ooo", ".osso", "occo.", "occo.", "occo.", "occco", ".occc", ".occc", "..occ"];
export const RAISED = [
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
export const mirror = (rows: string[]) => rows.map((r) => [...r].reverse().join(""));

/** Small things on a desk: 7 wide at most, standing on their last row. */
export const CLUTTER: { rows: string[]; pal: Record<string, string> }[] = [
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
