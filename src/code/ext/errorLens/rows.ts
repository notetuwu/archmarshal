// What each line has, for the problems shown in the line: the line as it's seen (a fold counts as the line it's
// folded into), its worst problem and how many more, the line's tint and its number's dot. Also whether it's on.
import { RangeSet, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutterLineClass, type DecorationSet } from "@codemirror/view";
import { forEachDiagnostic, setDiagnosticsEffect, type Diagnostic } from "@codemirror/lint";
import { foldedRanges } from "@codemirror/language";
import { kept } from "../../files";

export type Sev = "error" | "warning" | "info" | "hint";
export const RANK: Record<string, number> = { hint: 0, info: 1, warning: 2, error: 3 };
const SEVS: Sev[] = ["hint", "info", "warning", "error"];
export const sevOf = (d: Diagnostic): Sev => (d.severity in RANK ? (d.severity as Sev) : "error");

// ---- On or off (the person's choice, for every editor) ----
const KEY = "cs-errorlens";
let on = kept.get<boolean>(KEY, true) !== false;
const showOn = () => document.documentElement.classList.toggle("cs-lens-off", !on);
showOn();
/** Whether the problems are shown in the line now. */
export const lensOn = () => on;
/** Switches it on or off for every editor, and remembers that. */
export function setLensOn(value: boolean) {
  on = value;
  kept.set(KEY, on);
  showOn();
}

// ---- What each line has ----
/** A line (as it's seen: a folded stretch counts as the line it's folded into) with problems. `from`: where the line
 *  starts; `end`: where it ends on screen; `at`: where its worst problem is; `more`: how many others it has. */
export interface Row {
  from: number;
  end: number;
  at: number;
  sev: Sev;
  text: string;
  more: number;
}
interface Lens {
  rows: Row[];
  tint: DecorationSet;
  marks: RangeSet<GutterMarker>;
}
const NONE: Lens = { rows: [], tint: Decoration.none, marks: RangeSet.empty };

const TINT = Object.fromEntries(
  SEVS.map((s) => [s, Decoration.line({ class: `cs-lens-line cs-lens-${s}` })]),
) as Record<Sev, Decoration>;
class Dot extends GutterMarker {
  constructor(readonly sev: Sev) {
    super();
    this.elementClass = `cs-lens-g cs-lens-${sev}`;
  }
  eq(o: Dot) {
    return o.sev === this.sev;
  }
}
const DOT = Object.fromEntries(SEVS.map((s) => [s, new Dot(s)])) as Record<Sev, Dot>;

/** The line a place is seen on: from the start of the line a fold hides it in, to the end of the last line folded
 *  into that one. */
export function seenLine(state: EditorState, pos: number): { from: number; end: number } {
  const doc = state.doc,
    folds = foldedRanges(state);
  const line = doc.lineAt(Math.max(0, Math.min(pos, doc.length)));
  let from = line.from,
    end = line.to;
  if (!folds.size) return { from, end };
  for (let again = true; again;) {
    again = false;
    folds.between(from, from, (f, t) => {
      if (f < from && t >= from) {
        from = doc.lineAt(f).from;
        again = true;
        return false;
      }
    });
  }
  for (let again = true; again;) {
    again = false;
    folds.between(end, end, (f, t) => {
      if (f <= end && t > end) {
        end = doc.lineAt(t).to;
        again = true;
        return false;
      }
    });
  }
  return { from, end };
}
/** A message as one line (the rest is read by opening it). */
const oneLine = (message: string) => {
  const t = message.trim().split(/\r?\n/, 1)[0].trim();
  return t.length > 400 ? `${t.slice(0, 400)}…` : t;
};

function build(state: EditorState): Lens {
  const rows: Row[] = [];
  // (The problems come in the order of the text, so those of one line follow each other.)
  let cur: Row | null = null,
    worst = -1;
  forEachDiagnostic(state, (d, at) => {
    if (!cur || at > cur.end || at < cur.from) {
      const seen = seenLine(state, at);
      cur = rows.length && rows[rows.length - 1].from === seen.from ? rows[rows.length - 1] : null;
      if (!cur) {
        cur = { ...seen, at, sev: "hint", text: "", more: -1 };
        rows.push(cur);
        worst = -1;
      }
    }
    cur.more++;
    const rank = RANK[sevOf(d)];
    if (rank > worst) {
      worst = rank;
      cur.sev = sevOf(d);
      cur.text = oneLine(d.message);
      cur.at = at;
    }
  });
  if (!rows.length) return NONE;
  rows.sort((a, b) => a.from - b.from);
  const tint: Range<Decoration>[] = [],
    marks: Range<GutterMarker>[] = [];
  for (const r of rows) {
    tint.push(TINT[r.sev].range(r.from));
    marks.push(DOT[r.sev].range(r.from));
  }
  return { rows, tint: Decoration.set(tint), marks: RangeSet.of(marks) };
}
export const lensField = StateField.define<Lens>({
  create: build,
  update(lens, tr) {
    const changed =
      tr.docChanged ||
      tr.effects.some((e) => e.is(setDiagnosticsEffect)) ||
      foldedRanges(tr.startState) !== foldedRanges(tr.state);
    return changed ? build(tr.state) : lens;
  },
  provide: (f) => [EditorView.decorations.from(f, (l) => l.tint), gutterLineClass.from(f, (l) => l.marks)],
});
/** The row a place is on (null: its line has no problem). */
export function rowAt(state: EditorState, pos: number): Row | null {
  const { from } = seenLine(state, pos);
  return state.field(lensField).rows.find((r) => r.from === from) || null;
}
