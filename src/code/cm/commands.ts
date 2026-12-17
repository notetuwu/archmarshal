// The editor's commands (../../commands/ names them; the person sets their keys): which of CodeMirror's they are,
// two of its own, and the language server's (run by the servers of the view they're run in).
import { EditorSelection } from "@codemirror/state";
import { EditorView, type Command, type KeyBinding } from "@codemirror/view";
import {
  addCursorAbove,
  addCursorBelow,
  copyLineDown,
  copyLineUp,
  cursorMatchingBracket,
  deleteLine,
  indentLess,
  indentMore,
  insertBlankLine,
  moveLineDown,
  moveLineUp,
  selectLine,
  selectParentSyntax,
  toggleBlockComment,
  toggleComment,
} from "@codemirror/commands";
import { foldAll, foldCode, getIndentation, indentString, unfoldAll, unfoldCode } from "@codemirror/language";
import { gotoLine, openSearchPanel, selectNextOccurrence, selectSelectionMatches } from "@codemirror/search";
import { startCompletion } from "@codemirror/autocomplete";
import { nextDiagnostic, openLintPanel, previousDiagnostic } from "@codemirror/lint";
import { showSignatureHelp } from "../ext/hover";
import { setEditorCommands, setFindView } from "../../commands";
import type { Lsp } from "../lsp";

/** Replace: a find field opens with the field to replace in. */
const openReplace: Command = (view) => {
  openSearchPanel(view);
  requestAnimationFrame(() => {
    const f = view.dom.querySelector<HTMLInputElement>(".cm-search input[name=replace]");
    f?.focus();
    f?.select();
  });
  return true;
};
/** A new line above the cursor's, indented like it. */
const insertLineAbove: Command = (view) => {
  if (view.state.readOnly) return false;
  const st = view.state;
  view.dispatch(
    st.changeByRange((r) => {
      const line = st.doc.lineAt(r.head),
        ind = indentString(st, getIndentation(st, line.from) ?? /^\s*/.exec(line.text)![0].length);
      return {
        changes: { from: line.from, insert: `${ind}${st.lineBreak}` },
        range: EditorSelection.cursor(line.from + ind.length),
      };
    }),
    { scrollIntoView: true, userEvent: "input" },
  );
  return true;
};
/** The editor's commands (../commands.ts names them): which of CodeMirror's they are. The language server's are
 *  added per editor (each code view has its own servers). */
const OWN: Record<string, Command> = {
  "editor.find": openSearchPanel,
  "editor.replace": openReplace,
  "editor.goToLine": gotoLine,
  "editor.matchingBracket": cursorMatchingBracket,
  "editor.comment": toggleComment,
  "editor.blockComment": toggleBlockComment,
  "editor.cursorAbove": addCursorAbove,
  "editor.cursorBelow": addCursorBelow,
  "editor.nextMatch": selectNextOccurrence,
  "editor.allMatches": selectSelectionMatches,
  "editor.selectLine": selectLine,
  "editor.expand": selectParentSyntax,
  "editor.moveUp": moveLineUp,
  "editor.moveDown": moveLineDown,
  "editor.copyUp": copyLineUp,
  "editor.copyDown": copyLineDown,
  "editor.deleteLine": deleteLine,
  "editor.lineAfter": insertBlankLine,
  "editor.lineBefore": insertLineAbove,
  "editor.indent": indentMore,
  "editor.outdent": indentLess,
  "editor.fold": foldCode,
  "editor.unfold": unfoldCode,
  "editor.foldAll": foldAll,
  "editor.unfoldAll": unfoldAll,
  "editor.suggest": startCompletion,
  "editor.signature": showSignatureHelp,
  "editor.problems": openLintPanel,
  "editor.nextProblem": nextDiagnostic,
  "editor.prevProblem": previousDiagnostic,
};
/** CodeMirror's keys, without those of the commands above (theirs are the person's to set). */
const owned = new Set<unknown>(Object.values(OWN));
export const freeKeys = (list: readonly KeyBinding[]) => list.filter((b) => !owned.has(b.run) && !owned.has(b.shift));
/** Which editor's servers a view belongs to (the language server's commands are run by them). */
export const lspOf = new WeakMap<EditorView, Lsp>();
const lspCommand =
  (name: keyof Lsp["commands"]): Command =>
  (view) => {
    const l = lspOf.get(view);
    return l ? l.commands[name](view) : false;
  };
setEditorCommands({
  ...OWN,
  "editor.definition": lspCommand("definition"),
  "editor.typeDefinition": lspCommand("typeDefinition"),
  "editor.implementation": lspCommand("implementation"),
  "editor.references": lspCommand("references"),
  "editor.peekDefinition": lspCommand("peekDefinition"),
  "editor.peekImplementation": lspCommand("peekImplementation"),
  "editor.peekReferences": lspCommand("references"),
  "editor.rename": lspCommand("rename"),
  "editor.format": lspCommand("format"),
});
setFindView((el) => EditorView.findFromDOM(el));
