// What the code view reads and changes of its files' texts (shown or not), and what it asks of their language
// servers through the editor (problems, the status bar, names, installs and restarts).
import type { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { kindGlyph } from "../ext/completion";
import type { LspInfo, LspReach, Problem } from "../lsp";
import type { EditorsCtx } from "./parts";

export function textApi(ctx: EditorsCtx) {
  const { bufs, lsp, stateOf, apply } = ctx;
  return {
    /** The open files (as the view names them), and one's text now, saved or not (null: not open). */
    paths: () => [...bufs.keys()],
    docText: (path: string): string | null => stateOf(path)?.doc.toString() ?? null,
    /** What's selected in a file ("" for nothing, or when it isn't open), and text put in its place. */
    selection(path: string): string {
      const s = stateOf(path);
      return s ? s.sliceDoc(s.selection.main.from, s.selection.main.to) : "";
    },
    replaceSelection(path: string, text: string) {
      const s = stateOf(path);
      if (s && !s.readOnly) apply(path, s.replaceSelection(text));
    },
    /** Changes to an open file's text, shown or not (places in the text as it is now; they can be undone there, and the
     *  file has unsaved changes after). Says whether they were made (not in a file that can't be changed). */
    edit(path: string, changes: { from: number; to: number; insert: string }[]): boolean {
      const s = stateOf(path);
      if (!s || s.readOnly) return false;
      apply(path, { changes });
      return true;
    },
    /** The view a file is shown in (null: it isn't shown). */
    viewOf: (path: string): EditorView | null => bufs.get(path)?.at?.view ?? null,
    /** The problems the language servers found: in the open files, and in the others they report on. */
    problems: (): Problem[] => lsp.problems(),
    /** The view's files for the Problems tab (null: not wanted any more), what the problems cover, and the kinds of
     *  file a language server is there for. */
    lspProject: (paths: string[] | null) => lsp.project(paths),
    lspReach: (): { servers: LspReach[]; rest: { n: number; exts: string[] } } => lsp.reach(),
    lspExts: (): string[] => lsp.exts(),
    /** What a file's language server is doing, for the status bar (null: there's none for its kind). */
    lspInfo: (path: string): LspInfo | null => lsp.info(path),
    /** The names the file defines, from its language server (null: none running for it). */
    symbols: (path: string) => lsp.symbols(path),
    /** The completion list's glyph for a kind of name (it's in this part of the page, which is loaded when needed). */
    glyph: kindGlyph,
    /** Where the cursor is in a file, shown or not (lines and columns from 1; null: it isn't open). */
    place(path: string): { line: number; col: number } | null {
      const s = stateOf(path);
      if (!s) return null;
      const h = s.selection.main.head,
        l = s.doc.lineAt(h);
      return { line: l.number, col: h - l.from + 1 };
    },
    /** Installs the language server a file needs, and starts it. */
    lspInstall: (path: string) => lsp.install(path),
    /** Files of the folder changed on disk (which, when known): the language servers look again. */
    lspTouched: (changes?: { path: string; kind: "add" | "change" | "remove" }[]) => lsp.touched(changes),
    /** Starts a file's language server again (all of them without a file). */
    lspRestart: (path?: string) => lsp.restart(path),
    focus(path: string) {
      bufs.get(path)?.at?.view.focus();
    },
    find(path: string) {
      const at = bufs.get(path)?.at;
      if (at) openSearchPanel(at.view);
    },
  };
}
