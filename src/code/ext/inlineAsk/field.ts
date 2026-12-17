// What the question box is about, in the editor's state: its stretch of the text (it follows edits), the lines
// marked quietly, and the box drawn as a block under the last of them.
import { StateEffect, StateField, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import type { AskModel } from "./model";
import { AskWidget } from "./widget";

export interface Ask {
  m: AskModel;
  from: number;
  to: number;
}
export const setAsk = StateEffect.define<Ask | null>();
export const setRange = StateEffect.define<{ from: number; to: number }>();
/** The last line of what it's about (a selection that ends at the start of a line ends on the line before). */
export const lastLine = (a: { from: number; to: number }, doc: Text) =>
  doc.lineAt(a.to > a.from && doc.lineAt(a.to).from === a.to ? a.to - 1 : a.to);
export const askField = StateField.define<Ask | null>({
  create: () => null,
  update(v, tr) {
    let set = false;
    for (const e of tr.effects)
      if (e.is(setAsk)) {
        v = e.value;
        set = true;
      }
    if (v && tr.docChanged && !set) {
      // (It follows the text: what's typed right before or after it isn't part of it.)
      const from = tr.changes.mapPos(v.from, 1),
        to = Math.max(from, tr.changes.mapPos(v.to, -1));
      v = { ...v, from, to };
    }
    if (v) for (const e of tr.effects) if (e.is(setRange)) v = { ...v, from: e.value.from, to: e.value.to };
    return v;
  },
  provide: (f) =>
    EditorView.decorations.compute([f], (s): DecorationSet => {
      const a = s.field(f);
      if (!a) return Decoration.none;
      const doc = s.doc,
        first = doc.lineAt(Math.min(a.from, doc.length)),
        last = lastLine(a, doc),
        marks: Range<Decoration>[] = [];
      for (let n = first.number; n <= last.number && n < first.number + 3000; n++)
        marks.push(ON.range(doc.line(n).from));
      marks.push(Decoration.widget({ widget: new AskWidget(a.m), block: true, side: 1 }).range(last.to));
      return Decoration.set(marks, true);
    }),
});
const ON = Decoration.line({ class: "cs-ask-on" });
