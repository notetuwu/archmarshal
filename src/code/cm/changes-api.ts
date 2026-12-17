// Places and changes in the code view's files: going to a line (pointed at for a moment), what changed against git
// shown in the text or marked beside it, and a file dropped or renamed.
import { Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Chunk, unifiedMergeView } from "@codemirror/merge";
import { fileOf } from "../ext/shared";
import { diffPart, filePart, lf, lspPart, type EditorsCtx } from "./parts";

export function changesApi(ctx: EditorsCtx) {
  const { bufs, lsp, blank, stateOf, apply, flash, mark, release } = ctx;
  return {
    /** Goes to a line of a file that is shown (in the middle of the view), and points at it for a moment. */
    reveal(path: string, line: number, point = true) {
      const at = bufs.get(path)?.at;
      if (!at) return;
      const doc = at.view.state.doc,
        l = doc.line(Math.max(1, Math.min(doc.lines, Math.round(line) || 1)));
      at.view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "center" }) });
      if (point) flash(path, [{ line: l.number, kind: "at" }]);
    },
    /** Shows what changed against `original` (git's last commit) in the text itself, or stops showing it (null). */
    diff(path: string, original: string | null) {
      const buf = bufs.get(path);
      if (!buf || buf.original === original) return;
      buf.original = original;
      apply(path, {
        effects: diffPart.reconfigure(
          original == null
            ? []
            : unifiedMergeView({
                original: lf(original),
                mergeControls: false,
                gutter: true,
                collapseUnchanged: { margin: 3, minSize: 8 },
              }),
        ),
      });
      mark(path);
    },
    /** The file as git last committed it (null: it's the same, or there's no git): the lines that differ get a mark
     *  beside them, which opens to show what was there. */
    head(path: string, text: string | null) {
      const buf = bufs.get(path);
      if (!buf || buf.head === text) return;
      buf.head = text;
      mark(path);
    },
    /** Where the first change is (for jumping there when the changes are opened). */
    firstChange(path: string): number {
      const buf = bufs.get(path),
        s = stateOf(path);
      if (!buf || !s || buf.original == null) return 1;
      const c = Chunk.build(Text.of(lf(buf.original).split("\n")), s.doc, { scanLimit: 800, timeout: 150 })[0];
      return c ? s.doc.lineAt(Math.min(c.fromB, s.doc.length)).number : 1;
    },
    drop(path: string) {
      lsp.close(path);
      const buf = bufs.get(path);
      if (buf?.at) {
        const at = buf.at;
        release(at);
        at.view.setState(blank());
      }
      bufs.delete(path);
    },
    /** A file got another name: its state goes with it. */
    rename(from: string, to: string) {
      const buf = bufs.get(from);
      if (!buf || from === to) return;
      lsp.close(from);
      bufs.delete(from);
      bufs.set(to, buf);
      if (buf.at) buf.at.path = to;
      apply(to, { effects: [filePart.reconfigure(fileOf.of(to)), lspPart.reconfigure([])] });
      lsp.open(to, false);
    },
    /** Goes to a place in a file that is shown (line and columns from 1; with `endCol` that stretch is selected),
     *  with the keyboard there. Says whether the file was shown. */
    select(path: string, line: number, col = 1, endCol?: number): boolean {
      const at = bufs.get(path)?.at;
      if (!at) return false;
      const doc = at.view.state.doc,
        l = doc.line(Math.max(1, Math.min(doc.lines, Math.round(line) || 1)));
      const from = Math.min(l.to, l.from + Math.max(0, col - 1)),
        to = endCol ? Math.min(l.to, l.from + Math.max(0, endCol - 1)) : from;
      at.view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: "center" }),
      });
      at.view.focus();
      return true;
    },
  };
}
