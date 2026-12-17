// The furniture that stands at the sides of a room: plants, coffee, easels, racks, books, cabinets and the rest.
import { each, g, moves, p, r, soft } from "./svg";
import { picture, swatches } from "./wall-kit";

export interface Piece {
  h: number;
  art: string;
}
export const plant: Piece = {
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
export const coffee: Piece = {
  h: 20,
  art:
    r(3, 2, 28, 18, "#0a1120") +
    r(5.5, 3, 23, 11.5, "#a06c50") +
    r(21, 4, 3, 4, "#f7cf9b") +
    r(14, 0, 8, 8.5, "#ef9a62") +
    r(14.5, 0.5, 7, 2.4, "#632a22"),
};
export const easel: Piece = {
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
export const palette: Piece = {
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
export const rack: Piece = {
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
export const speaker: Piece = {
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
export const books: Piece = {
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
export const cabinet: Piece = {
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
export const letterbox: Piece = {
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
export const globe: Piece = {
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
export const trophies: Piece = {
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
