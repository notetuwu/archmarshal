// All of a line's messages, opened in full from it (a click on its message, or "Show the problems on this line"),
// each a way to its place. Escape shuts them.
import i18n from "i18next";
import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { EditorView, closeHoverTooltips, keymap, showTooltip, type Tooltip } from "@codemirror/view";
import { forEachDiagnostic, setDiagnosticsEffect, type Diagnostic } from "@codemirror/lint";
import { RANK, lensField, sevOf, type Row } from "./rows";

const showFor = StateEffect.define<number | null>();
function tipFor(state: EditorState, lineFrom: number): Tooltip | null {
  const row = state.field(lensField).rows.find((r) => r.from === lineFrom);
  if (!row) return null;
  const found: { d: Diagnostic; at: number }[] = [];
  forEachDiagnostic(state, (d, at) => {
    if (at >= row.from && at <= row.end) found.push({ d, at });
  });
  found.sort((a, b) => RANK[sevOf(b.d)] - RANK[sevOf(a.d)] || a.at - b.at);
  // (Below the place of the worst one; a place a fold hides has none, so then it's the line's start.)
  const hidden = state.doc.lineAt(row.at).from !== row.from;
  return {
    pos: hidden ? row.from : row.at,
    above: false,
    create(view) {
      const dom = document.createElement("div");
      dom.className = "cm-tooltip-lint cs-lens-tip";
      for (const { d, at } of found) {
        const item = dom.appendChild(document.createElement("div")),
          line = view.state.doc.lineAt(Math.min(at, view.state.doc.length));
        item.className = `cm-diagnostic cm-diagnostic-${sevOf(d)}`;
        item.title = i18n.t("codeTools:errorLens.goTo", { line: line.number, column: at - line.from + 1 });
        item.appendChild(document.createElement("span")).textContent = d.message;
        if (d.source) {
          const src = item.appendChild(document.createElement("div"));
          src.className = "cm-diagnosticSource";
          src.textContent = d.source;
        }
        item.onmousedown = (e) => {
          e.preventDefault();
          const pos = Math.min(at, view.state.doc.length);
          view.dispatch({
            selection: { anchor: pos },
            effects: EditorView.scrollIntoView(pos, { y: "nearest" }),
            userEvent: "select",
          });
          view.focus();
        };
      }
      return { dom };
    },
  };
}
export const tipField = StateField.define<{ line: number; tip: Tooltip } | null>({
  create: () => null,
  update(open, tr) {
    for (const e of tr.effects)
      if (e.is(showFor)) {
        const tip = e.value == null ? null : tipFor(tr.state, e.value);
        return tip ? { line: e.value!, tip } : null;
      }
    // (It goes when the person does something else: types, or puts the cursor elsewhere.)
    return open && (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(setDiagnosticsEffect))) ? null : open;
  },
  provide: (f) => showTooltip.from(f, (v) => v?.tip ?? null),
});
/** Opens a line's messages (or shuts them when they're the ones open), with the cursor at its worst problem. */
export function open(view: EditorView, row: Row) {
  if (view.state.field(tipField)?.line === row.from) {
    view.dispatch({ effects: showFor.of(null) });
    return;
  }
  const hidden = view.state.doc.lineAt(row.at).from !== row.from,
    pos = hidden ? row.from : row.at;
  view.dispatch({
    selection: { anchor: pos },
    effects: [showFor.of(row.from), closeHoverTooltips, EditorView.scrollIntoView(pos, { y: "nearest" })],
  });
}
export const shut = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      if (!view.state.field(tipField, false)) return false;
      view.dispatch({ effects: showFor.of(null) });
      return true;
    },
  },
]);
