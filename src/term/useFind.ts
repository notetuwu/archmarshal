// Find in a terminal (Ctrl+F, Term.tsx): what's looked for, whether case counts, every match in what the terminal
// keeps (its scrollback too) and which one is shown.
import { useRef, useState, type RefObject } from "react";
import type { Terminal as XTerm } from "@xterm/xterm";
import type { Hit } from "./types";

export function useFind(term: RefObject<XTerm | null>) {
  const [finding, setFinding] = useState(false);
  const [q, setQ] = useState(""),
    [caseOn, setCaseOn] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]),
    [at, setAt] = useState(-1);
  const findBox = useRef<HTMLInputElement>(null);
  /** Opens the bar, with what is selected (one line) to look for. */
  const openFind = () => {
    const sel = term.current?.getSelection() || "";
    if (sel && !sel.includes("\n")) setQ(sel);
    setFinding(true);
    requestAnimationFrame(() => {
      findBox.current?.focus();
      findBox.current?.select();
    });
  };

  // Find: every match in what the terminal keeps (its scrollback too), the one nearest the bottom shown first.
  const search = (text: string, sensitive: boolean, from?: number) => {
    const t = term.current;
    if (!t || !text) {
      setHits([]);
      setAt(-1);
      t?.clearSelection();
      return;
    }
    const b = t.buffer.active,
      found: Hit[] = [],
      want = sensitive ? text : text.toLowerCase();
    for (let row = 0; row < b.length; row++) {
      const raw = b.getLine(row)?.translateToString(true) ?? "",
        line = sensitive ? raw : raw.toLowerCase();
      for (let i = line.indexOf(want); i >= 0; i = line.indexOf(want, i + 1))
        found.push({ row, col: i, len: want.length });
    }
    setHits(found);
    const pick = found.length ? (from !== undefined ? Math.min(from, found.length - 1) : found.length - 1) : -1;
    show(found, pick);
  };
  const show = (list: Hit[], i: number) => {
    setAt(i);
    const t = term.current;
    if (!t) return;
    if (i < 0) {
      t.clearSelection();
      return;
    }
    const h = list[i];
    t.select(h.col, h.row, h.len);
    const top = t.buffer.active.viewportY;
    if (h.row < top || h.row >= top + t.rows) t.scrollToLine(Math.max(0, h.row - Math.floor(t.rows / 2)));
  };
  const step = (by: number) => {
    if (hits.length) show(hits, (at + by + hits.length) % hits.length);
  };
  const endFind = () => {
    setFinding(false);
    term.current?.clearSelection();
    term.current?.focus();
  };

  return { finding, q, setQ, caseOn, setCaseOn, hits, at, findBox, openFind, search, step, endFind };
}

/** The find bar's state and what it can do. */
export type Find = ReturnType<typeof useFind>;
