// How deep each line is, for the indent guides (indentGuides.ts): the file's own indent step, found as VS Code finds
// it, each line's levels (a blank line's from the lines around it), and the bright guide of the cursor's block.
import { StateField, countColumn, type EditorState } from "@codemirror/state";
import { getIndentUnit } from "@codemirror/language";

/** The file's own indent step in columns, found as VS Code finds it (the editor's indent unit says only what Tab
 *  puts in, 2 spaces unless told otherwise, so a file indented by 4 would get twice the guides): from its first
 *  thousand lines, tabs when most lines start with one, else the most common step between one line's indentation
 *  and the next (steps of 1 are alignment, like a doc comment's " *", and don't count). */
function detectUnit(state: EditorState): number {
  const doc = state.doc,
    steps = new Map<number, number>();
  let tabs = 0,
    spaced = 0,
    prev = 0;
  for (let n = 1, seen = 0; n <= doc.lines && seen < 1000; n++) {
    const text = doc.line(n).text;
    const lead = /^[ \t]*/.exec(text)![0];
    if (lead.length === text.length) continue; // (blank)
    seen++;
    if (lead.includes("\t")) {
      tabs++;
      prev = -1;
      continue;
    }
    if (lead.length) spaced++;
    if (prev >= 0) {
      const d = Math.abs(lead.length - prev);
      if (d >= 2 && d <= 8) steps.set(d, (steps.get(d) || 0) + 1);
    }
    prev = lead.length;
  }
  if (tabs > spaced) return state.tabSize;
  let best = 0,
    most = 0;
  for (const [d, c] of steps)
    if (c > most || (c === most && d < best)) {
      best = d;
      most = c;
    }
  return best || Math.max(1, getIndentUnit(state));
}
/** The step, found again when the text changes (cheap: a thousand lines at most). */
export const unitField = StateField.define<number>({
  create: detectUnit,
  update: (v, tr) => (tr.docChanged || tr.reconfigured ? detectUnit(tr.state) : v),
});

/** How many lines up and down a blank line looks for one with text (past that it gets no guides). */
const REACH = 400;
/** How far the bright guide's block is followed up and down from the cursor. */
const BLOCK_REACH = 3000;

/** A line's levels, worked out once per pass. A blank line takes them from the lines with text around it, as VS
 *  Code does: the same as they have when they're alike, else one deeper than the shallower of them. */
export class Levels {
  memo = new Map<number, number>();
  unit: number;
  tab: number;
  constructor(readonly state: EditorState) {
    this.unit = state.field(unitField);
    this.tab = state.tabSize;
  }
  /** The indentation of a line with text, in columns (-1: blank). */
  cols(n: number): number {
    const text = this.state.doc.line(n).text;
    let i = 0;
    while (i < text.length && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++;
    return i === text.length ? -1 : countColumn(text, this.tab, i);
  }
  of(n: number): number {
    let v = this.memo.get(n);
    if (v != null) return v;
    const c = this.cols(n);
    if (c >= 0) v = Math.ceil(c / this.unit);
    else {
      const doc = this.state.doc;
      let up = -1,
        down = -1;
      for (let k = n - 1; k >= 1 && k >= n - REACH; k--) {
        const x = this.cols(k);
        if (x >= 0) {
          up = Math.ceil(x / this.unit);
          break;
        }
      }
      for (let k = n + 1; k <= doc.lines && k <= n + REACH; k++) {
        const x = this.cols(k);
        if (x >= 0) {
          down = Math.ceil(x / this.unit);
          break;
        }
      }
      v = up < 0 || down < 0 ? 0 : up === down ? up : Math.min(up, down) + 1;
    }
    this.memo.set(n, v);
    return v;
  }
}

/** The bright guide: its level (0 is the first column) and the lines it runs over (null: none). As VS Code does:
 *  on a line that opens a deeper block, that block's guide; elsewhere the guide of the block the line is in. */
export function activeGuide(lv: Levels, line: number): { level: number; from: number; to: number } | null {
  const doc = lv.state.doc,
    here = lv.of(line);
  const next = line < doc.lines ? lv.of(line + 1) : 0;
  let level: number, from: number, to: number;
  if (next > here) {
    level = here;
    from = to = line + 1;
  } else if (here > 0) {
    level = here - 1;
    from = to = line;
  } else return null;
  while (from - 1 >= 1 && line - from < BLOCK_REACH && lv.of(from - 1) > level) from--;
  while (to + 1 <= doc.lines && to - line < BLOCK_REACH && lv.of(to + 1) > level) to++;
  return { level, from, to };
}
