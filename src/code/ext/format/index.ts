// Formatting a file, or what's selected in it, as an editor with the Prettier extension does: a file Prettier
// understands is formatted by Prettier (the folder's own, else one downloaded: server/code/format/), any other by
// its language server, if that knows how. The new text goes in as the changes that make it (a diff), in one step
// that one undo takes back, so the cursor, the selection and the scroll stay where they belong. A syntax error is
// said with its line, and nothing changes. Used by "Format the file" (Shift+Alt+F, lsp.ts's command), "Format the
// selection" (here) and, when it's switched on, saving (CodeSpace.tsx, through formatFile).
// Which of the two is asked first is the person's choice for the kind of file (choice.ts: by itself, Prettier
// or the language server); a choice that can't be met now falls back to by itself, said once.
// This index is the editor's side (CodeSpace.tsx loads it lazily). What the status bar and Settings use without the
// editor is imported from its own file: langs.ts, choice.ts, formatters.ts, store.ts, FormatStatus.tsx and
// FormatterKinds.tsx (with useMenu.ts). None of those loads CodeMirror.
import "./pick";

export { formatFile, type FormatJob, type Formatted } from "./file";
export { formatForSave, formatOff, formatView } from "./view";
