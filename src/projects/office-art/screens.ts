// What a desk's screen shows: by the room's kind while someone works, and the error, waiting and done screens.
import { each, moves, p, r } from "./svg";
import type { Kind } from "./types";

// ---- What a screen shows (45 × 26, from -22.5,1.5), by the room's kind ----
const lines = (list: [number, number, string][]) =>
  list.map(([x, w, c], i) => r(-18 + x, 5 + i * 4, w, 2.2, c, moves("draw", i * 0.7))).join("");
export const SCREEN: Record<Kind, (a: string) => string> = {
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
export const ERROR_SCREEN = p(
  "-6,7 -3.5,7 0,11 3.5,7 6,7 6,9 2.5,14 6,19 6,21 3.5,21 0,17 -3.5,21 -6,21 -6,19 -2.5,14 -6,9",
  "#ffd0d0",
);
export const WAIT_SCREEN =
  r(-15, 5, 30, 12, "#0a1120", 'opacity=".55"') +
  r(-12, 8, 18, 2.2, "#ffe0a0") +
  r(-12, 12, 11, 2.2, "#ffe0a0", 'opacity=".6"') +
  r(-11, 20, 10, 4, "#ffc14d") +
  r(2, 20, 10, 4, "#8a7550");
export const DONE_SCREEN = p("-8,14 -5,11 -1.5,14.5 6,7 9,10 -1.5,20.5", "#6cc890");
