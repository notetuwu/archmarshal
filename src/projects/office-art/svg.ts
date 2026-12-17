// Small helpers that write the pictures' SVG: rectangles, polygons, groups, and the moves of office.css.

export const r = (x: number, y: number, w: number, h: number, fill: string, more = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
export const p = (pts: string, fill: string) => `<polygon points="${pts}" fill="${fill}"/>`;
export const g = (x: number, y: number, s: number, inner: string, more = "") =>
  `<g transform="translate(${x} ${y}) scale(${s})" ${more}>${inner}</g>`;
/** Round and slanted things are drawn smooth; everything else has hard edges. */
export const soft = (inner: string) => `<g shape-rendering="auto">${inner}</g>`;
export const each = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join("");
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Moves: `kind` is one of the animations in office.css, `after` where in it this one starts. */
export const moves = (kind: string, after: number, more = "") =>
  `class="of-${kind}" style="animation-delay:${-after}s;${more}"`;
