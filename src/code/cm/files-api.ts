// A file's text in the editor: made from what's on disk, read back as it would be saved, marked saved, and replaced
// by a newer text from the disk (the lines that changed lit up).
import { EditorState, Text, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Chunk } from "@codemirror/merge";
import { fileOf } from "../ext/shared";
import { BOM, filePart, fromDisk, langPart, lf, type Buf, type EditorsCtx, type Mark } from "./parts";

export function fileApi(ctx: EditorsCtx) {
  const { bufs, hooks, lsp, extensions, stateOf, apply, flash, cursor } = ctx;
  return {
    /** A file's text as it is on disk: makes its state (or starts it over). `name`: the file's name when `path` isn't
     *  one (a file as a commit left it); `readOnly`: not to be changed. Says which language it took it for. */
    set(path: string, text: string, o: { name?: string; readOnly?: boolean } = {}): string {
      const desc = LanguageDescription.matchFilename(languages, (o.name || path).split("/").pop() || path);
      const state = EditorState.create({
        doc: lf(text),
        extensions: [
          extensions,
          filePart.of(fileOf.of(path)),
          o.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [],
        ],
      });
      const was = bufs.get(path);
      const buf: Buf = {
        state,
        base: state.doc,
        eol: /\r\n/.test(text) ? "\r\n" : "\n",
        bom: text.startsWith(BOM),
        original: null,
        head: null,
        marked: null,
        flashAt: 0,
        dirty: false,
        lang: desc?.name || "",
        at: was?.at || null,
      };
      bufs.set(path, buf);
      if (buf.at) {
        buf.at.view.setState(state);
        cursor(buf.at.view);
      }
      // The language's grammar is a part of its own, fetched the first time a file of that kind is opened.
      if (desc)
        desc
          .load()
          .then((support) => {
            if (bufs.get(path) === buf) apply(path, { effects: langPart.reconfigure(support) });
          })
          .catch(() => {
            /* shown plain */
          });
      // Its language server, when there's one for its kind.
      lsp.open(path, !!o.readOnly || !!o.name);
      return buf.lang;
    },
    has: (path: string) => bufs.has(path),
    shown: (path: string) => !!bufs.get(path)?.at,
    /** The text as it would be saved (with the line ends the file came with). */
    text(path: string): string {
      const s = stateOf(path),
        buf = bufs.get(path);
      return s && buf ? (buf.bom ? BOM : "") + s.doc.sliceString(0, undefined, buf.eol) : "";
    },
    /** What's in the editor is what's on disk now. */
    saved(path: string, text: string) {
      const buf = bufs.get(path),
        s = stateOf(path);
      if (!buf || !s) return;
      buf.base = Text.of(lf(text).split("\n"));
      const dirty = !s.doc.eq(buf.base);
      if (dirty !== buf.dirty) {
        buf.dirty = dirty;
        hooks.onDirty(path, dirty);
      }
    },
    /** The file changed on disk: its new text goes in where the old differs, so the view stays where it is; the lines
     *  that changed light up (`show`). Says the first line that changed (0: none). */
    replace(path: string, text: string, show: boolean): number {
      const buf = bufs.get(path),
        s = stateOf(path);
      let first = 0;
      if (!buf || !s) return 0;
      const next = lf(text),
        old = s.doc.toString();
      buf.eol = /\r\n/.test(text) ? "\r\n" : "\n";
      buf.bom = text.startsWith(BOM);
      if (old !== next) {
        const max = Math.min(old.length, next.length);
        let a = 0,
          z = 0;
        while (a < max && old.charCodeAt(a) === next.charCodeAt(a)) a++;
        while (z < max - a && old.charCodeAt(old.length - 1 - z) === next.charCodeAt(next.length - 1 - z)) z++;
        const before = s.doc;
        apply(path, {
          changes: { from: a, to: old.length - z, insert: next.slice(a, next.length - z) },
          annotations: [fromDisk.of(true), Transaction.addToHistory.of(false)],
        });
        const now = stateOf(path)!.doc;
        first = now.lineAt(Math.min(a, now.length)).number;
        if (show) {
          const marks: Mark[] = [];
          for (const c of Chunk.build(before, now, { scanLimit: 800, timeout: 150 })) {
            if (c.fromB >= c.toB) continue; // (only taken out: nothing to light up)
            const from = now.lineAt(Math.min(c.fromB, now.length)).number,
              to = now.lineAt(Math.min(c.endB, now.length)).number;
            for (let n = from; n <= to && marks.length < 4000; n++)
              marks.push({ line: n, kind: c.fromA >= c.toA ? "add" : "chg" });
          }
          flash(path, marks);
        }
      }
      buf.base = stateOf(path)!.doc;
      if (buf.dirty) {
        buf.dirty = false;
        hooks.onDirty(path, false);
      }
      return first;
    },
  };
}
