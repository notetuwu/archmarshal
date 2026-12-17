// The peek in the editor's state: which one is open (it closes when the text changes), drawn as a block under the
// line it was opened on.
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import type { Model } from "./model";
import { PeekWidget } from "./widget";

export const setPeek = StateEffect.define<Model | null>();
export const peekField = StateField.define<Model | null>({
  create: () => null,
  update(m, tr) {
    let set = false;
    for (const e of tr.effects)
      if (e.is(setPeek)) {
        m = e.value;
        set = true;
      }
    // (What it shows was found in the text as it was.)
    if (m && tr.docChanged && !set) m = null;
    return m;
  },
  provide: (f) =>
    EditorView.decorations.compute([f], (s): DecorationSet => {
      const m = s.field(f);
      return m
        ? Decoration.set([
            Decoration.widget({ widget: new PeekWidget(m), block: true, side: 1 }).range(Math.min(m.pos, s.doc.length)),
          ])
        : Decoration.none;
    }),
});
