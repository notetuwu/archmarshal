// The editor of code mode: CodeMirror 6, as a part of the page of its own (CodeSpace.tsx loads it when the first file
// is opened). Every open file keeps its own state (text, undo, cursor, scroll), whether it's shown or not; each group
// of tabs has one editor (a "view") that shows one of them at a time, so going from tab to tab, or moving a tab to
// another group, loses nothing. Its look is all in styles.css, from the theme's variables.
//
// The keys that do something to the text are commands (../../commands/): the person can change them, and the command
// palette lists them. CodeMirror's own keymaps keep only the keys that aren't (arrows, Home, Backspace, undo…). The
// language servers (../lsp/) give completion, problems, hover and the like to the files they understand.
//
// Here: create.ts (the editors of one code view), with files-api.ts, changes-api.ts, text-api.ts and view.ts (what
// the code view does with them); extensions.ts (what every file's editor has), commands.ts (the editor's commands),
// parts.ts (what they share), hooks.ts and phrases.ts.
export { createEditors, type Editors, type EditorView1 } from "./create";
export type { EditorHooks } from "./hooks";
