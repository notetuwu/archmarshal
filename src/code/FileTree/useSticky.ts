// The open folders you're inside stay at the top of the tree while it scrolls (as VS Code's sticky scroll): each open
// folder's row is `position: sticky` within the box of its folder's rows (TreeRows.tsx, css/tree.css). Here: how many
// may stay, which ones are held right now (they get a background, so the rows pass behind them), and going to one.
import { useEffect, useState, type RefObject } from "react";
import type { Row } from "./types";

/** At most this many stay, and no more than this part of the tree's height. */
const MOST = 7,
  PART = 0.4;

/** What scrolls: the tree itself, or the list of a project's several folders it's in. */
const scrollerOf = (tree: HTMLElement) => tree.closest<HTMLElement>(".cs-roots") ?? tree;

/** Marks the rows held at the top (`data-stuck`; "last": the lowest of them, with the line under it). */
function mark(tree: HTMLElement) {
  const top = tree.getBoundingClientRect().top,
    from = Math.max(top, scrollerOf(tree).getBoundingClientRect().top);
  // (All measured first, then all marked: the layout is worked out once.)
  const rows = [...tree.querySelectorAll<HTMLElement>(".cs-row.sticks")],
    held = rows.filter((r) => {
      const at = r.getBoundingClientRect();
      // Away from its place, and not yet pushed up behind the folders above it.
      return (
        at.top - r.parentElement!.getBoundingClientRect().top > 0.5 &&
        at.bottom - from > parseFloat(getComputedStyle(r).top) + 1
      );
    });
  for (const r of rows) {
    const i = held.indexOf(r);
    if (i < 0) delete r.dataset.stuck;
    else r.dataset.stuck = i === held.length - 1 ? "last" : "";
  }
}

/** How many open folders may stay at the top (by the tree's height), keeping the marks while it scrolls. */
export function useSticky(box: RefObject<HTMLDivElement | null>, rows: Row[]): number {
  const [most, setMost] = useState(MOST);
  useEffect(() => {
    const tree = box.current;
    if (!tree) return;
    const scroller = scrollerOf(tree),
      again = () => mark(tree);
    const size = new ResizeObserver(() => {
      const row = tree.querySelector<HTMLElement>(".cs-row")?.offsetHeight || 24;
      setMost(Math.max(1, Math.min(MOST, Math.floor((scroller.clientHeight * PART) / row))));
      again();
    });
    size.observe(scroller);
    scroller.addEventListener("scroll", again, { passive: true });
    return () => {
      size.disconnect();
      scroller.removeEventListener("scroll", again);
    };
  }, [box]);
  useEffect(() => {
    if (box.current) mark(box.current);
  }, [box, rows, most]);
  return most;
}

/** Scrolls a folder held at the top back to its own place in the list. Whether it was held. */
export function unstick(row: HTMLElement): boolean {
  if (row.dataset.stuck === undefined) return false;
  const tree = row.closest<HTMLElement>(".cs-tree")!;
  scrollerOf(tree).scrollTop += row.parentElement!.getBoundingClientRect().top - row.getBoundingClientRect().top;
  mark(tree);
  return true;
}
/** Scrolls a row into view, clear of the folders held above it. */
export const showRow = (row: HTMLElement | null | undefined) => {
  if (row && !unstick(row)) row.scrollIntoView({ block: "nearest" });
};
