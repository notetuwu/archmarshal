// The pieces the editor's files share: a file's state as it's kept (Buf) and the view showing it (Shown), the
// compartments each file's state has, the lines lit up for a moment, and what the parts of createEditors share.
import { Annotation, Compartment, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import type { Text, TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet } from "@codemirror/view";
import type { Lsp } from "../lsp";
import type { EditorHooks } from "./hooks";

/** The middle button held and dragged makes a cursor on each line it passes (as Shift+Alt and the left one does);
 *  this keeps the browser from starting to scroll by itself when it's pressed. */
export const noAutoScroll = ViewPlugin.define((view) => {
  const down = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };
  view.scrollDOM.addEventListener("mousedown", down);
  return { destroy: () => view.scrollDOM.removeEventListener("mousedown", down) };
});

/** One line to light up for a moment: added, changed, or "it's here" (follow mode). */
export type Mark = { line: number; kind: "add" | "chg" | "at" };
export const flashNow = StateEffect.define<Mark[] | null>();
export const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects)
      if (e.is(flashNow)) {
        const doc = tr.state.doc;
        set = e.value
          ? Decoration.set(
              e.value
                .filter((m) => m.line >= 1 && m.line <= doc.lines)
                .map((m) => Decoration.line({ class: `cs-flash-${m.kind}` }).range(doc.line(m.line).from)),
              true,
            )
          : Decoration.none;
      }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});
/** A change that came from the disk, not from the person. */
export const fromDisk = Annotation.define<boolean>();
export const langPart = new Compartment(),
  diffPart = new Compartment(),
  filePart = new Compartment(),
  lspPart = new Compartment(),
  phrasePart = new Compartment();
export const FLASH_MS = 2400;
export const BOM = String.fromCharCode(0xfeff);
/** A file's text as the editor holds it: line ends as "\n", without the byte-order mark (both are put back on saving). */
export const lf = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, "\n");

export interface Shown {
  view: EditorView;
  path: string | null;
  timer: number;
}
export interface Buf {
  state: EditorState;
  base: Text;
  eol: string;
  bom: boolean;
  scroll?: StateEffect<unknown>;
  original: string | null;
  head: string | null;
  marked: string | null;
  flashAt: number;
  dirty: boolean;
  lang: string;
  at: Shown | null;
}

/** What the parts of one editor (create.ts) share: its files, its hooks and servers, and how a file's state changes. */
export interface EditorsCtx {
  hooks: EditorHooks;
  bufs: Map<string, Buf>;
  extensions: Extension;
  lsp: Lsp;
  blank(): EditorState;
  stateOf(path: string): EditorState | undefined;
  apply(path: string, spec: TransactionSpec): void;
  flash(path: string, marks: Mark[]): void;
  mark(path: string): void;
  release(s: Shown): void;
  cursor(view: EditorView): void;
}
