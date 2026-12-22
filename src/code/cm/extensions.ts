// What every file's editor has: CodeMirror's parts (numbers, folding, brackets, more cursors, find), its keys
// without those of the commands (commands.ts), and the editor's own parts, each a file of its own in ../ext/.
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { glidingCursors } from "./caret";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { lintKeymap } from "@codemirror/lint";
import { classHighlighter } from "@lezer/highlight";
import { changeMarks } from "../cm-changes";
import { hostOf } from "../ext/shared";
import { errorLens } from "../ext/errorLens";
import { links } from "../ext/links";
import { contextMenu } from "../ext/contextMenu";
import { snippets } from "../ext/snippets";
import { inlineAi } from "../ext/inlineAi";
import { codeTheme } from "../ext/codeTheme";
import { peek } from "../ext/peek";
import { scrollbar } from "../ext/scrollbar";
import { indentGuides } from "../ext/indentGuides";
import { inlineAsk } from "../ext/inlineAsk";
import { blame } from "../ext/blame";
import type { EditorHooks } from "./hooks";
import { freeKeys } from "./commands";
import { diffPart, flashField, langPart, lspPart, noAutoScroll, phrasePart } from "./parts";
import { cmPhrases } from "./phrases";

/** `listener`: the editor's own, which tells the code view what happens. */
export function baseExtensions(hooks: EditorHooks, listener: Extension): Extension {
  return [
    lineNumbers(),
    changeMarks,
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    glidingCursors,
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    syntaxHighlighting(classHighlighter),
    bracketMatching(),
    closeBrackets(),
    // More cursors: Alt+click adds one, and a block is made by dragging with the middle button or with Shift+Alt.
    rectangularSelection({ eventFilter: (e) => e.button === 1 || (e.button === 0 && e.altKey && e.shiftKey) }),
    noAutoScroll,
    EditorView.clickAddsSelectionRange.of((e) => e.altKey && !e.shiftKey),
    // (Ctrl+click on a name goes to where it's defined: ext/links.ts.)
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    keymap.of([
      ...freeKeys(closeBracketsKeymap),
      ...freeKeys(completionKeymap),
      ...freeKeys(defaultKeymap),
      ...freeKeys(searchKeymap),
      ...freeKeys(historyKeymap),
      ...freeKeys(foldKeymap),
      ...freeKeys(lintKeymap),
      indentWithTab,
    ]),
    flashField,
    langPart.of([]),
    diffPart.of([]),
    lspPart.of([]),
    phrasePart.of(cmPhrases()),
    listener,
    // The editor's parts, each a file of its own in ext/ (they find the file and the code view through ext/shared.ts).
    hostOf.of({
      locate: (path) => hooks.locate(path),
      say: (text, ok) => hooks.say(text, ok),
      open: (path, at) => hooks.openAt(path, at),
      hidden: (path) => hooks.hidden(path),
    }),
    errorLens,
    links,
    contextMenu,
    snippets,
    inlineAi,
    codeTheme,
    peek,
    scrollbar,
    indentGuides,
    inlineAsk,
    blame,
  ];
}
