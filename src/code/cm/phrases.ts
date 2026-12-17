// CodeMirror's own words (the find bar, folding, the lint panel, the merge view's buttons), in the page's language.
import { EditorState } from "@codemirror/state";
import i18n from "i18next";

/** The keys are CodeMirror's English phrases; "$" is where it puts a number. */
export const cmPhrases = () =>
  EditorState.phrases.of({
    Find: i18n.t("code:cm.find"),
    Replace: i18n.t("code:cm.replace"),
    next: i18n.t("code:cm.next"),
    previous: i18n.t("code:cm.previous"),
    all: i18n.t("code:cm.all"),
    "match case": i18n.t("code:cm.matchCase"),
    regexp: i18n.t("code:cm.regexp"),
    "by word": i18n.t("code:cm.byWord"),
    replace: i18n.t("code:cm.replaceOne"),
    "replace all": i18n.t("code:cm.replaceAll"),
    close: i18n.t("code:cm.close"),
    "current match": i18n.t("code:cm.currentMatch"),
    "on line": i18n.t("code:cm.onLine"),
    "replaced $ matches": i18n.t("code:cm.replacedMatches"),
    "replaced match on line $": i18n.t("code:cm.replacedOnLine"),
    "Go to line": i18n.t("code:cm.goToLine"),
    go: i18n.t("code:cm.go"),
    "Fold line": i18n.t("code:cm.foldLine"),
    "Unfold line": i18n.t("code:cm.unfoldLine"),
    "folded code": i18n.t("code:cm.foldedCode"),
    unfold: i18n.t("code:cm.unfold"),
    to: i18n.t("code:cm.to"),
    "Folded lines": i18n.t("code:cm.foldedLines"),
    "Unfolded lines": i18n.t("code:cm.unfoldedLines"),
    "Control character": i18n.t("code:cm.controlCharacter"),
    "Selection deleted": i18n.t("code:cm.selectionDeleted"),
    Diagnostics: i18n.t("code:cm.diagnostics"),
    "No diagnostics": i18n.t("code:cm.noDiagnostics"),
    Completions: i18n.t("code:cm.completions"),
    Accept: i18n.t("code:cm.accept"),
    Reject: i18n.t("code:cm.reject"),
    "Revert this chunk": i18n.t("code:cm.revertChunk"),
    "$ unchanged lines": i18n.t("code:cm.unchangedLines"),
    "$ more lines": i18n.t("code:cm.moreLines"),
  });
