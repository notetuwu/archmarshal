// What the overview in the bar down the right marks: changed lines, find matches, the selection's other occurrences,
// errors and warnings, and the cursors; each kind in its lane and colour.
import type { EditorState } from "@codemirror/state";
import { forEachDiagnostic } from "@codemirror/lint";
import { SearchCursor, getSearchQuery, searchPanelOpen } from "@codemirror/search";
import { getChunks } from "@codemirror/merge";
import { changeTicks } from "../../cm-changes";

/** At most this many marks of a kind (more say nothing a bar 1000 px high could show). */
const MAX_FIND = 5000,
  MAX_SAME = 2000,
  MAX_PROBLEMS = 2000;

/** Where a mark goes across the bar: changes at the left, find and occurrences in the middle, problems at the right. */
export const LANE = { chg: [0, 4], mid: [4, 9], prob: [9, 14], all: [0, 14] } as const;
export type Lane = keyof typeof LANE;
export const COLOURS = ["add", "mod", "del", "error", "warning", "find", "same", "cursor"] as const;
export type Colour = (typeof COLOURS)[number];
/** How see-through a kind of mark is drawn (1 where not said). */
export const ALPHA: Partial<Record<Colour, number>> = { find: 0.85, same: 0.55, cursor: 0.85 };
/** A mark: from the line `from` is on to the line `to` is on. */
export interface Tick {
  from: number;
  to: number;
  lane: Lane;
  colour: Colour;
}

// ---- What the marks are ----
export function changeMarks(state: EditorState): Tick[] {
  const diff = getChunks(state);
  if (diff && diff.chunks.length) {
    // (The diff view: its chunks are in the text as it is now.)
    const len = state.doc.length;
    return diff.chunks.slice(0, 2000).map((c) => ({
      from: Math.min(c.fromB, len),
      to: Math.min(Math.max(c.fromB, c.toB - 1), len),
      lane: "chg" as const,
      colour: (c.fromB >= c.toB ? "del" : c.fromA >= c.toA ? "add" : "mod") as Colour,
    }));
  }
  return changeTicks(state).map((t) => ({ from: t.from, to: t.to, lane: "chg" as const, colour: t.kind }));
}
export function problemMarks(state: EditorState): Tick[] {
  // Errors and warnings only (as VS Code's bar has them); the errors drawn last, over the warnings.
  const errors: Tick[] = [],
    warnings: Tick[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    if (d.severity !== "error" && d.severity !== "warning") return;
    const list = d.severity === "error" ? errors : warnings;
    if (list.length < MAX_PROBLEMS) list.push({ from, to: Math.max(from, to - 1), lane: "prob", colour: d.severity });
  });
  return [...warnings, ...errors];
}
export function findMarks(state: EditorState): Tick[] {
  if (!searchPanelOpen(state)) return [];
  const q = getSearchQuery(state);
  if (!q.valid || !q.search) return [];
  const out: Tick[] = [],
    cur = q.getCursor(state);
  for (let r = cur.next(); !r.done && out.length < MAX_FIND; r = cur.next())
    out.push({ from: r.value.from, to: r.value.from, lane: "mid", colour: "find" });
  return out;
}
export function sameMarks(state: EditorState): Tick[] {
  const sel = state.selection.main;
  if (sel.empty || sel.to - sel.from > 200) return [];
  const text = state.sliceDoc(sel.from, sel.to);
  if (!text.trim() || text.includes("\n")) return [];
  const out: Tick[] = [],
    cur = new SearchCursor(state.doc, text);
  for (cur.next(); !cur.done && out.length < MAX_SAME; cur.next())
    out.push({ from: cur.value.from, to: cur.value.from, lane: "mid", colour: "same" });
  return out.length > 1 ? out : [];
}
export const cursorMarks = (state: EditorState): Tick[] =>
  state.selection.ranges.slice(0, 50).map((r) => ({ from: r.head, to: r.head, lane: "all", colour: "cursor" }));
/** What the change marks come from (the same object while they're the same). */
export const changeKey = (s: EditorState) => getChunks(s)?.chunks ?? changeTicks(s);
