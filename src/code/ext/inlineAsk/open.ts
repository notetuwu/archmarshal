// Opening the box ("Ask about this", the command editor.ask): about the code at the cursor, or back into the one
// that's open when it's asked about the same code again.
import { EditorView, closeHoverTooltips } from "@codemirror/view";
import i18n from "i18next";
import { setEditorCommands } from "../../../commands";
import { fileOf, hostOf } from "../shared";
import { askField, lastLine, setAsk } from "./field";
import { aboutHere } from "./about";
import { AskModel } from "./model";

function openAsk(view: EditorView): boolean {
  const st = view.state,
    host = st.facet(hostOf),
    path = st.facet(fileOf),
    was = st.field(askField, false);
  const r = aboutHere(st);
  if (was) {
    const sel = st.selection.main,
      first = st.doc.lineAt(was.from).from,
      end = lastLine(was, st.doc).to;
    // (Asked again about the same code, or with the cursor in it: the keyboard goes back into the box.)
    if ((sel.empty && sel.head >= first && sel.head <= end) || (r.from === was.from && r.to === was.to)) {
      was.m.focus = true;
      if (was.m.view !== view) was.m.view = view;
      view.dispatch({ effects: EditorView.scrollIntoView(end, { y: "nearest" }) });
      was.m.changed();
      return true;
    }
    was.m.stop();
    was.m.closed = true;
  }
  const name = path.split("/").pop() || path;
  const locked = host?.hidden(path) ? i18n.t("codeTools:ask.hiddenFile", { file: name }) : "";
  const m = new AskModel(view, r.kind, r.name, locked);
  // (The box about the name under the pointer would lie over it.)
  view.dispatch({ effects: [setAsk.of({ m, from: r.from, to: r.to }), closeHoverTooltips] });
  return true;
}
setEditorCommands({ "editor.ask": openAsk });
