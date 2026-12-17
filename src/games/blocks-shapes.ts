// Blocks' pieces and sizes, and what it draws beside the board (the next piece, the rows and the level).
import i18n from "i18next";
import type { Colors } from "./game";

export const COLS = 10,
  ROWS = 20,
  CELL = 18,
  SIDE = COLS * CELL + 14;
export type Shape = number[][];
export const SHAPES: Shape[] = [
  [[1, 1, 1, 1]],
  [
    [1, 1],
    [1, 1],
  ],
  [
    [0, 1, 0],
    [1, 1, 1],
  ],
  [
    [1, 0, 0],
    [1, 1, 1],
  ],
  [
    [0, 0, 1],
    [1, 1, 1],
  ],
  [
    [0, 1, 1],
    [1, 1, 0],
  ],
  [
    [1, 1, 0],
    [0, 1, 1],
  ],
];
export const LINE_POINTS = [0, 100, 300, 500, 800];

export interface Piece {
  kind: number;
  shape: Shape;
  x: number;
  y: number;
}

export const turn = (s: Shape): Shape => s[0].map((_, x) => s.map((row) => row[x]).reverse());

/** Beside the board: what comes next, the rows and the level. `cell` draws one square. */
export function drawSide(
  g: CanvasRenderingContext2D,
  c: Colors,
  colors: string[],
  at: { next: number; lines: number; level: number },
  cell: (x: number, y: number, color: string, size: number) => void,
) {
  g.fillStyle = c.muted;
  g.font = "600 11px Inter, system-ui, sans-serif";
  g.textBaseline = "top";
  g.fillText(i18n.t("settings:games.blocks.next").toLocaleUpperCase(i18n.language), SIDE, 10);
  SHAPES[at.next].forEach((row, dy) =>
    row.forEach((v, dx) => {
      if (v) cell(SIDE + dx * 16, 30 + dy * 16, colors[at.next], 16);
    }),
  );
  g.fillText(i18n.t("settings:games.blocks.rows").toLocaleUpperCase(i18n.language), SIDE, 90);
  g.fillText(i18n.t("settings:games.blocks.level").toLocaleUpperCase(i18n.language), SIDE, 140);
  g.fillStyle = c.ink;
  g.font = "700 18px Inter, system-ui, sans-serif";
  g.fillText(String(at.lines), SIDE, 106);
  g.fillText(String(at.level), SIDE, 156);
}
