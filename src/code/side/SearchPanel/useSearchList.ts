// The Search tab's list: the rows (a file, then its matches unless it's folded), the row the keyboard is on, and
// going to a row, folding a file, opening a match.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { SideProps } from "../types";
import { idOf, type Result, type Row } from "./search-shared";

export function useSearchList(found: Result | null, listEl: RefObject<HTMLDivElement | null>, open: SideProps["open"]) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  /** The row the keyboard is on (none until the list is gone into): its name, and where it was, for when it's gone
   *  from the list (replaced, say) and the one that took its place is meant. */
  const [sel, setSel] = useState<{ id: string; i: number } | null>(null);
  // ---- The list ----
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const g of found?.groups || []) {
      out.push({ g });
      if (!folded.has(g.key)) for (const m of g.matches) out.push({ g, m });
    }
    return out;
  }, [found, folded]);
  const at = useMemo(() => {
    if (!sel || !rows.length) return -1;
    const i = rows.findIndex((r) => idOf(r) === sel.id);
    return i >= 0 ? i : Math.min(sel.i, rows.length - 1);
  }, [rows, sel]);
  // Something else was looked for: the list starts at its top, with no row picked.
  const asked = found?.query;
  useEffect(() => {
    setSel(null);
    listEl.current?.scrollTo(0, 0);
  }, [asked]);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) listEl.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
    moved.current = false;
  }, [at]);
  const go = (i: number) => {
    const n = Math.max(0, Math.min(rows.length - 1, i));
    if (!rows[n]) return;
    moved.current = true;
    setSel({ id: idOf(rows[n]), i: n });
  };
  const fold = (key: string, shut?: boolean) =>
    setFolded((f) => {
      const n = new Set(f);
      if (shut ?? !n.has(key)) n.add(key);
      else n.delete(key);
      return n;
    });
  const pick = (r: Row) => {
    if (r.m) open(r.g.key, { line: r.m.line, col: r.m.col, endCol: r.m.endCol });
    else fold(r.g.key);
  };
  return { rows, at, go, fold, folded, setFolded, pick };
}
