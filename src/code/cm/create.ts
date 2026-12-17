// The editors of one code view: every open file's state (shown or not), what's done to a file's state whether it's
// shown or not, and its language servers. What the code view can do with them is in files-api.ts, changes-api.ts,
// text-api.ts and view.ts.
import { EditorState, Text, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { onLanguage } from "../../i18n";
import { setHead } from "../cm-changes";
import { createLsp } from "../lsp";
import { fileOf } from "../ext/shared";
import type { EditorHooks } from "./hooks";
import { baseExtensions } from "./extensions";
import { cmPhrases } from "./phrases";
import {
  FLASH_MS,
  flashNow,
  fromDisk,
  lf,
  lspPart,
  phrasePart,
  type Buf,
  type EditorsCtx,
  type Mark,
  type Shown,
} from "./parts";
import { fileApi } from "./files-api";
import { changesApi } from "./changes-api";
import { textApi } from "./text-api";
import { editorView } from "./view";

/** How many lines the cursor has to move for the move to be remembered as a place to go back to (as VS Code). */
const JUMP_LINES = 10;

export function createEditors(hooks: EditorHooks) {
  const bufs = new Map<string, Buf>();
  const cursor = (view: EditorView) => {
    const path = view.state.facet(fileOf);
    if (!path) return;
    const sel = view.state.selection.main,
      line = view.state.doc.lineAt(sel.head);
    hooks.onCursor(path, line.number, sel.head - line.from + 1, sel.to - sel.from);
  };
  const listener = EditorView.updateListener.of((u) => {
    const path = u.state.facet(fileOf),
      buf = bufs.get(path);
    if (!buf) return;
    if (u.docChanged) hooks.onChange(path);
    // (A reload from disk says itself whether anything is unsaved, once the new text is what's saved.)
    if (u.docChanged && u.transactions.some((t) => t.docChanged && !t.annotation(fromDisk))) {
      const dirty = !u.state.doc.eq(buf.base);
      if (dirty !== buf.dirty) {
        buf.dirty = dirty;
        hooks.onDirty(path, dirty);
      }
      hooks.onType(path);
    }
    if (u.focusChanged && u.view.hasFocus) hooks.onFocus(path);
    if (u.docChanged || u.selectionSet || (u.focusChanged && u.view.hasFocus)) cursor(u.view);
    // Going back and forward: a jump (to a definition, or far) is remembered from where it left; typing never is.
    if (u.selectionSet && !u.docChanged && hooks.onJump) {
      const a = u.startState.selection.main.head,
        b = u.state.selection.main.head,
        la = u.startState.doc.lineAt(a),
        lb = u.state.doc.lineAt(b).number;
      const toDefinition = u.transactions.some((t) => t.isUserEvent("select.definition"));
      if (Math.abs(lb - la.number) > JUMP_LINES || (toDefinition && a !== b))
        hooks.onJump(path, { line: la.number, col: a - la.from + 1 });
    }
  });
  const extensions = baseExtensions(hooks, listener);
  const blank = () => EditorState.create({ doc: "", extensions: [EditorState.readOnly.of(true)] });

  const stateOf = (path: string) => {
    const buf = bufs.get(path);
    return buf ? (buf.at ? buf.at.view.state : buf.state) : undefined;
  };
  /** Changes a file's state, shown or not (a change to the text of one that isn't shown, like a rename in other
   *  files, says itself whether the file has unsaved changes, as one that's shown does as it's typed in). */
  const apply = (path: string, spec: TransactionSpec) => {
    const buf = bufs.get(path);
    if (!buf) return;
    if (buf.at) {
      buf.at.view.dispatch(spec);
      return;
    }
    const tr = buf.state.update(spec);
    buf.state = tr.state;
    if (tr.docChanged) lsp.touched();
    if (tr.docChanged && !tr.annotation(fromDisk)) {
      hooks.onChange(path);
      const dirty = !tr.state.doc.eq(buf.base);
      if (dirty !== buf.dirty) {
        buf.dirty = dirty;
        hooks.onDirty(path, dirty);
      }
    }
  };
  const flash = (path: string, marks: Mark[]) => {
    const buf = bufs.get(path);
    if (!buf || !marks.length) return;
    apply(path, { effects: flashNow.of(marks) });
    buf.flashAt = Date.now();
    const at = buf.at;
    if (at) {
      clearTimeout(at.timer);
      at.timer = window.setTimeout(() => {
        if (at.path === path && bufs.get(path)?.at === at) at.view.dispatch({ effects: flashNow.of(null) });
      }, FLASH_MS);
    }
  };
  /** The marks beside the lines that differ from the last commit: there unless the changes are shown in the text itself. */
  const mark = (path: string) => {
    const buf = bufs.get(path);
    if (!buf) return;
    const want = buf.original != null ? null : buf.head;
    if (want === buf.marked) return;
    buf.marked = want;
    apply(path, { effects: setHead.of(want == null ? null : Text.of(lf(want).split("\n"))) });
  };
  /** A view lets go of the file it shows (its state and place are kept). */
  const release = (s: Shown) => {
    const buf = s.path ? bufs.get(s.path) : undefined;
    if (buf && buf.at === s) {
      buf.state = s.view.state;
      buf.scroll = s.view.scrollSnapshot();
      buf.at = null;
    }
    clearTimeout(s.timer);
    s.path = null;
  };

  // Another language: every file's CodeMirror words follow.
  const offLanguage = onLanguage(() => {
    const words = cmPhrases();
    for (const path of bufs.keys()) apply(path, { effects: phrasePart.reconfigure(words) });
  });

  const lsp = createLsp({
    locate: (path) => hooks.locate(path),
    nameOf: (abs) => hooks.nameOf(abs),
    async display(path) {
      hooks.display(path);
      // (Its tab opens and its text is read: the view is there once it's shown.)
      for (let i = 0; i < 100; i++) {
        const at = bufs.get(path)?.at;
        if (at) return at.view;
        await new Promise((r) => setTimeout(r, 50));
      }
      return null;
    },
    doc: (path) => stateOf(path)?.doc ?? null,
    view: (path) => bufs.get(path)?.at?.view ?? null,
    apply,
    attach: (path, ext) => apply(path, { effects: lspPart.reconfigure(ext) }),
    changed: () => hooks.onLsp(),
    say: (text) => hooks.say(text),
  });
  const ctx: EditorsCtx = { hooks, bufs, extensions, lsp, blank, stateOf, apply, flash, mark, release, cursor };

  return {
    ...fileApi(ctx),
    ...changesApi(ctx),
    ...textApi(ctx),
    /** Ends this editor's language servers (the code view is gone). */
    destroy() {
      lsp.destroy();
      offLanguage();
    },
    /** An editor in `parent`, for one group of tabs: it shows one file at a time. */
    view: (parent: HTMLElement) => editorView(ctx, parent),
  };
}
export type Editors = ReturnType<typeof createEditors>;
export type EditorView1 = ReturnType<Editors["view"]>;
