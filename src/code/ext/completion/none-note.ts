// Asked for, and nothing to offer: a small note at the cursor says so (as VS Code's "No suggestions"); and a list
// or note left up when a file's editor was left isn't brought back with it.
import { StateEffect, StateField } from "@codemirror/state";
import { showTooltip, type EditorView } from "@codemirror/view";
import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import i18n from "i18next";
import { el } from "./meta";

export const noneAt = StateEffect.define<number | null>();
export const noneNote = StateField.define<number | null>({
  create: () => null,
  update: (at, tr) => {
    for (const e of tr.effects) if (e.is(noneAt)) return e.value;
    return tr.docChanged || tr.selection ? null : at;
  },
  provide: (f) =>
    showTooltip.from(f, (at) =>
      at == null
        ? null
        : {
            pos: at,
            above: false,
            create: () => ({ dom: el("div", "cmp-none", i18n.t("codeTools:completion.none")) }),
          },
    ),
});
export function sayNone(view: EditorView, pos: number) {
  // (Not while the list is being worked out: after it.)
  setTimeout(() => {
    if (view.state.selection.main.head !== pos || completionStatus(view.state) === "active") return;
    view.dispatch({ effects: noneAt.of(pos) });
    setTimeout(() => {
      if (view.state.field(noneNote, false) === pos) view.dispatch({ effects: noneAt.of(null) });
    }, 2500);
  }, 0);
}

/** A file's editor comes back into view (cm.ts swaps one editor's states): a list or note it had up when it was
 *  left isn't brought back with it. */
export function closeLeftovers(view: EditorView) {
  setTimeout(() => {
    if (completionStatus(view.state) !== null) closeCompletion(view);
    if (view.state.field(noneNote, false) != null) view.dispatch({ effects: noneAt.of(null) });
  }, 0);
}
