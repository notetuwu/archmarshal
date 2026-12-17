// The commit graph's lanes: which column each commit sits in, and the lines into and out of its row, worked out a
// page at a time (the commits come newest first, a commit before its parents). Each row is drawn by itself
// (GitHistory.tsx), so a row says where each line enters at its top and leaves at its bottom.
import type { GraphCommit } from "./git-types";

/** A line through a row: from column `a` at the top (or the dot, when `a` is -1) to column `b` at the bottom (or the
 *  dot, when `b` is -1), in lane colour `c`. */
export interface Seg {
  a: number;
  b: number;
  c: number;
}
export interface Row {
  c: GraphCommit;
  col: number;
  color: number;
  segs: Seg[];
  /** Columns with a line going on below. */ below: { col: number; c: number }[];
  width: number;
}

/** How many lane colours there are (git.css has --gl0 … --gl7). */
export const COLORS = 8;

/** The lanes as they stand between two rows: per column, the commit it waits for (or null) and its colour. */
export interface Lanes {
  ids: (string | null)[];
  colors: number[];
  next: number;
}
export const freshLanes = (): Lanes => ({ ids: [], colors: [], next: 0 });

/** Adds the rows for these commits to what the lanes were, and gives the rows and the lanes after them. */
export function layout(commits: GraphCommit[], was: Lanes): { rows: Row[]; lanes: Lanes } {
  const ids = [...was.ids],
    colors = [...was.colors];
  let next = was.next;
  const rows: Row[] = [];
  const free = () => {
    const i = ids.indexOf(null);
    return i < 0 ? ids.length : i;
  };
  for (const c of commits) {
    const before = ids.slice(),
      beforeColors = colors.slice();
    let col = ids.indexOf(c.id);
    if (col < 0) {
      col = free();
      ids[col] = c.id;
      colors[col] = next++ % COLORS;
    }
    const color = colors[col];
    // Every other lane that waited for this commit ends at its dot.
    for (let k = 0; k < ids.length; k++) if (k !== col && ids[k] === c.id) ids[k] = null;
    // The first parent goes on in this commit's lane; the others join a lane that waits for them, or start one.
    const [first, ...rest] = c.parents;
    ids[col] = first ?? null;
    if (first) {
      const j = ids.indexOf(first);
      if (j !== col && j >= 0 && j < col) {
        ids[col] = null;
      }
    }
    const out: { col: number; c: number }[] = [];
    if (first) {
      const j = ids.indexOf(first);
      out.push({ col: j, c: colors[j] });
    }
    for (const p of rest) {
      let j = ids.indexOf(p);
      if (j < 0) {
        j = free();
        ids[j] = p;
        colors[j] = next++ % COLORS;
      }
      out.push({ col: j, c: colors[j] });
    }
    while (ids.length && ids[ids.length - 1] == null) {
      ids.pop();
      colors.pop();
    }
    const segs: Seg[] = [];
    for (let k = 0; k < before.length; k++) {
      const id = before[k];
      if (id == null) continue;
      if (id === c.id) {
        segs.push({ a: k, b: -1, c: beforeColors[k] });
        continue;
      }
      const j = ids.indexOf(id);
      if (j >= 0) segs.push({ a: k, b: j, c: colors[j] });
    }
    for (const o of out) segs.push({ a: -1, b: o.col, c: o.c });
    const below = ids
      .map((id, k) => (id == null ? null : { col: k, c: colors[k] }))
      .filter((x): x is { col: number; c: number } => !!x);
    rows.push({ c, col, color, segs, below, width: Math.max(before.length, ids.length, col + 1) });
  }
  return { rows, lanes: { ids, colors, next } };
}
