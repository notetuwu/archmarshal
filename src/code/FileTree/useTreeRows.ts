// The tree's rows, as drawn: the open folders walked, with the row of something being named, and notes (loading,
// empty, cut); and the folders that hold something that changed a moment ago or that the harness is at.
import { useMemo } from "react";
import { parentsOf } from "../files";
import type { Tree } from "./useTree";
import type { Making, Row } from "./types";

export function useTreeRows(tree: Tree, making: Making | null, live: { path: string } | null | undefined) {
  const { dirs, expanded } = tree;
  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (dir: string, depth: number) => {
      if (making && making.dir === dir) out.push({ make: making.kind, dir, depth });
      const d = dirs[dir];
      if (!d?.entries) {
        if (dir) out.push(d?.error ? { note: "error", text: d.error, dir, depth } : { note: "loading", dir, depth });
        return;
      }
      if (!d.entries.length && dir && !(making && making.dir === dir)) out.push({ note: "empty", dir, depth });
      for (const e of d.entries) {
        out.push({ e, depth });
        if (e.dir && expanded.has(e.path)) walk(e.path, depth + 1);
      }
      if (d.more) out.push({ note: "more", dir, depth });
    };
    walk("", 0);
    return out;
  }, [dirs, expanded, making]);
  const entries = useMemo(() => rows.flatMap((r) => ("e" in r ? [r.e] : [])), [rows]);
  const freshDirs = useMemo(() => {
    const m = new Map<string, number>();
    for (const [p, n] of Object.entries(tree.recent))
      for (const u of parentsOf(p)) m.set(u, Math.max(n, m.get(u) || 0));
    return m;
  }, [tree.recent]);
  const liveDirs = useMemo(() => new Set(live ? parentsOf(live.path) : []), [live]);
  return { rows, entries, freshDirs, liveDirs };
}
