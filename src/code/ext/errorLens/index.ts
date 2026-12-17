// Problems shown in the line, as Error Lens does: a line with a problem is tinted by its worst one (error, warning,
// info, hint), that one's message is written after the line's end in the same colour ("+2 more" when there are
// others), and its line number gets a dot. Clicking a message, or "Show the problems on this line", opens all of the
// line's messages in full, each a way to its place.
//
// It all comes from the problems the editor's state holds (@codemirror/lint: the language servers put them there).
// The messages aren't in the text: they are drawn on a layer of their own over it, placed from where each line ends,
// so the cursor, the selection and copying work as they did. A line folded into another shows its problems on the
// line it's folded into. Whether it's on is the person's choice, remembered in the browser; off, a class on the page
// hides it everywhere at once (the wavy underlines stay). Its look is in ../../css/errorlens.css.
// The parts: rows.ts (what each line has), messages.ts (drawn after the lines), tip.ts (a line's messages opened),
// pane.ts (the pane's edge and the click).
import i18n from "i18next";
import { Prec, StateEffect, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setEditorCommands } from "../../../commands";
import { hostOf } from "../shared";
import { lensField, lensOn, rowAt, setLensOn } from "./rows";
import { messages } from "./messages";
import { open, shut, tipField } from "./tip";
import { pane } from "./pane";

// ---- Its commands (../../../commands lists them) ----
setEditorCommands({
  "editor.errorLens": (view) => {
    setLensOn(!lensOn());
    // (Every editor on the page draws its messages again, or takes them away.)
    for (const dom of document.querySelectorAll<HTMLElement>(".cm-editor"))
      EditorView.findFromDOM(dom)?.dispatch({ effects: redraw.of(null) });
    view.state
      .facet(hostOf)
      ?.say(lensOn() ? i18n.t("codeTools:errorLens.onToast") : i18n.t("codeTools:errorLens.offToast"), true);
    return true;
  },
  "editor.problemHere": (view) => {
    const row = rowAt(view.state, view.state.selection.main.head);
    if (row) open(view, row);
    else view.state.facet(hostOf)?.say(i18n.t("codeTools:errorLens.none"));
    return true;
  },
});
/** Nothing but a reason to draw again (the layer looks at every change that carries an effect). */
const redraw = StateEffect.define<null>();

export const errorLens: Extension = [lensField, tipField, messages, pane, Prec.high(shut)];
