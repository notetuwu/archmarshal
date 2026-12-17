// The suggestion in the text: what's suggested and where (kept while what's typed is what it says), and how it's
// shown after the cursor in quiet letters.
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";

/** What's suggested: the text, and where it would go (the cursor's place when it came). */
interface Ghost {
  pos: number;
  text: string;
}
export const setGhost = StateEffect.define<Ghost | null>();
export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(g, tr) {
    for (const e of tr.effects) if (e.is(setGhost)) return e.value;
    if (!g) return null;
    const sel = tr.newSelection;
    if (tr.docChanged) {
      // Typing what it says keeps the rest of it; any other change to the text drops it.
      const was = g,
        rest: Ghost[] = [];
      let n = 0;
      tr.changes.iterChanges((fromA, toA, _fromB, toB, ins) => {
        const text = ins.toString();
        if (
          ++n === 1 &&
          fromA === was.pos &&
          toA === was.pos &&
          text.length < was.text.length &&
          was.text.startsWith(text)
        )
          rest.push({ pos: toB, text: was.text.slice(text.length) });
      });
      if (n !== 1 || !rest.length) return null;
      g = rest[0];
    }
    return sel.ranges.length === 1 && sel.main.empty && sel.main.head === g.pos ? g : null;
  },
});

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: GhostWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-ghost";
    el.textContent = this.text;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  ignoreEvent() {
    return false;
  }
}
/** The suggestion in the text: after the cursor, and not while the completion list is open. */
export const ghostShown = EditorView.decorations.of((view) => {
  const g = view.state.field(ghostField, false);
  if (!g || completionStatus(view.state) === "active") return Decoration.none;
  return Decoration.set(Decoration.widget({ widget: new GhostWidget(g.text), side: 1 }).range(g.pos));
});
export const shownIn = (view: EditorView) => {
  const g = view.state.field(ghostField, false);
  return g && completionStatus(view.state) !== "active" ? g : null;
};
