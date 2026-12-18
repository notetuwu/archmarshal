// The open file's row is there to see in the tree (the folders above it open, and it's scrolled to), and the
// harness's file's too, while it's at it.
import { useEffect, type RefObject } from "react";
import { rowEl } from "./helpers";
import { showRow } from "./useSticky";
import type { Tree } from "./useTree";
import type { FileTreeProps, Row } from "./types";

export function useShowActive({
  tree,
  box,
  rows,
  active,
  live,
  setSel,
}: {
  tree: Tree;
  box: RefObject<HTMLDivElement | null>;
  rows: Row[];
  active: string | null;
  live: FileTreeProps["live"];
  setSel: (path: string) => void;
}) {
  // The open file's row is there to see: the folders above it open, and it's scrolled to.
  useEffect(() => {
    if (active) {
      tree.reveal(active);
      setSel(active);
    }
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = active && rows.some((r) => "e" in r && r.e.path === active);
  useEffect(() => {
    if (active && shown) showRow(rowEl(box, active));
  }, [active, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // The harness's file too, while it's at it.
  useEffect(() => {
    if (live) tree.reveal(live.path);
  }, [live?.path]); // eslint-disable-line react-hooks/exhaustive-deps
}
