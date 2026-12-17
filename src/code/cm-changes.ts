// The marks of what changed since the last commit, in the editor (part of the editor's own piece of the page, cm/):
// a thin bar beside the numbers of every line that differs from git's last commit (new lines green, changed ones blue,
// a small red corner where lines were taken out), the same as ticks along the scrollbar (ext/scrollbar/ draws them),
// and, on a click on a mark, that one change shown right under the line: what was there and what is there now, with
// buttons to go to the change before or after, to revert the change (one step to undo), to stage only this change
// (server/code/gitdo/: stagechange), and to close (Esc closes too).
// The state is in cm-changes-state.ts, the opened change in cm-changes-peek.ts.
import { RangeSetBuilder, type EditorState, type Extension } from "@codemirror/state";
import { GutterMarker, gutter, keymap } from "@codemirror/view";
import { changes, chunkAt, kindOf, linesOf, peek, setHead, setPeek, type Changes, type Kind } from "./cm-changes-state";
import { peekShown } from "./cm-changes-peek";

export { setHead };

class Bar extends GutterMarker {
  constructor(readonly kind: Kind) {
    super();
    this.elementClass = `cs-chg-${kind}`;
  }
  elementClass: string;
  eq(other: Bar) {
    return other.kind === this.kind;
  }
}
const BARS = { add: new Bar("add"), mod: new Bar("mod"), del: new Bar("del") };
const cache = new WeakMap<Changes, ReturnType<RangeSetBuilder<GutterMarker>["finish"]>>();
const bars = gutter({
  class: "cs-chg",
  markers(view) {
    const v = view.state.field(changes);
    let set = cache.get(v);
    if (!set) {
      const b = new RangeSetBuilder<GutterMarker>(),
        doc = view.state.doc;
      let last = 0;
      for (const c of v.chunks) {
        const [from, to] = linesOf(c, doc),
          kind = kindOf(c);
        for (let n = Math.max(from, last + 1); n <= to; n++) {
          b.add(doc.line(n).from, doc.line(n).from, BARS[kind]);
          last = n;
        }
      }
      cache.set(v, (set = b.finish()));
    }
    return set;
  },
  domEventHandlers: {
    mousedown(view, line) {
      const c = chunkAt(view.state, line.from);
      if (!c) return false;
      const open = view.state.field(peek),
        mine = open != null && chunkAt(view.state, open) === c;
      view.dispatch({ effects: setPeek.of(mine ? null : Math.min(c.fromB, view.state.doc.length)) });
      return true;
    },
  },
});

/** The same marks along the scrollbar (ext/scrollbar/ draws them): each change's first and last line (where each
 *  starts) and its kind, kept while the changes are the same. */
const NO_TICKS: readonly { from: number; to: number; kind: Kind }[] = [];
const ticksOf = new WeakMap<Changes, { from: number; to: number; kind: Kind }[]>();
export function changeTicks(state: EditorState): readonly { from: number; to: number; kind: Kind }[] {
  const v = state.field(changes, false);
  if (!v || !v.chunks.length) return NO_TICKS;
  let out = ticksOf.get(v);
  if (!out) {
    const doc = state.doc;
    out = v.chunks.slice(0, 2000).map((c) => {
      const [from, to] = linesOf(c, doc);
      return { from: doc.line(from).from, to: doc.line(to).from, kind: kindOf(c) };
    });
    ticksOf.set(v, out);
  }
  return out;
}

const closeKey = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      if (view.state.field(peek) == null) return false;
      view.dispatch({ effects: setPeek.of(null) });
      return true;
    },
  },
]);

export const changeMarks: Extension = [changes, peek, bars, peekShown, closeKey];
