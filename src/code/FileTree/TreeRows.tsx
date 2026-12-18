// The tree's rows, each folder's in a box with the folder's own row first: that row stays at the top while the box
// scrolls past (useSticky.ts).
import type { ReactNode } from "react";
import type { Row } from "./types";

export function TreeRows({ rows, draw }: { rows: Row[]; draw: (r: Row) => ReactNode }) {
  let i = 0;
  const level = (depth: number): ReactNode[] => {
    const out: ReactNode[] = [];
    while (i < rows.length && rows[i].depth >= depth) {
      const r = rows[i++];
      // (A closed folder has its box too, so opening it keeps its row as it is.)
      if ("e" in r && r.e.dir)
        out.push(
          <div key={r.e.path} role="presentation">
            {draw(r)}
            {level(depth + 1)}
          </div>,
        );
      else out.push(draw(r));
    }
    return out;
  };
  return <>{level(0)}</>;
}
