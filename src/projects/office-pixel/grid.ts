// The grid everything is drawn into, written out as SVG paths, and the small helpers beside it (dice, escaping).
import { INK } from "./palette";

// ---- The grid ----
export class Grid {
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
export function dice(words: string) {
  let n = 2166136261;
  for (const ch of words) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  return (sides: number) => {
    n = (Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9) | 0;
    const v = (n ^ (n >>> 13)) >>> 0;
    return v % sides;
  };
}
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
