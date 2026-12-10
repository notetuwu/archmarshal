// The editor of code mode: CodeMirror 6, as a part of the page of its own (CodeSpace.tsx loads it when the first file
// is opened). One editor shows one open file at a time; every open file keeps its own state (text, undo, cursor,
// scroll), so going from tab to tab loses nothing. Its look is all in codespace.css, from the theme's variables.
import { Annotation, Compartment, EditorState, StateEffect, StateField, Text, Transaction, type Extension, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, crosshairCursor, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection, type DecorationSet } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { LanguageDescription, bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { Chunk, unifiedMergeView } from "@codemirror/merge";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";

export interface PaneHooks {
  /** The file now differs from what was saved, or is the same again. */
  onDirty: (path: string, dirty: boolean) => void;
  /** Where the cursor is in the file shown (1-based), and how many characters are selected. */
  onCursor: (path: string, line: number, col: number, selected: number) => void;
  /** Ctrl+S in the editor. */
  onSave: () => void;
  /** The person changed the text themselves (not a reload from disk). */
  onType: (path: string) => void;
}

/** One line to light up for a moment: added, changed, or "it's here" (follow mode). */
type Mark = { line: number; kind: "add" | "chg" | "at" };
const flashNow = StateEffect.define<Mark[] | null>();
const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) if (e.is(flashNow)) {
      const doc = tr.state.doc;
      set = e.value ? Decoration.set(e.value.filter((m) => m.line >= 1 && m.line <= doc.lines).map((m) => Decoration.line({ class: `cs-flash-${m.kind}` }).range(doc.line(m.line).from)), true) : Decoration.none;
    }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});
/** A change that came from the disk, not from the person. */
const fromDisk = Annotation.define<boolean>();
const langPart = new Compartment(), diffPart = new Compartment();
const FLASH_MS = 2400;
const BOM = String.fromCharCode(0xfeff);
/** A file's text as the editor holds it: line ends as "\n", without the byte-order mark (both are put back on saving). */
const lf = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, "\n");

interface Buf { state: EditorState; base: Text; eol: string; bom: boolean; scroll?: StateEffect<unknown>; original: string | null; flashAt: number; dirty: boolean; lang: string }

/** The language a file is written in, by its name ("" when not known). */
export const languageOf = (name: string) => LanguageDescription.matchFilename(languages, name)?.name || "";

export function createPane(parent: HTMLElement, hooks: PaneHooks) {
  const bufs = new Map<string, Buf>();
  let cur: string | null = null, flashTimer = 0;

  const listener = EditorView.updateListener.of((u) => {
    if (!cur) return;
    const buf = bufs.get(cur);
    if (!buf) return;
    if (u.docChanged) {
      const dirty = !u.state.doc.eq(buf.base);
      if (dirty !== buf.dirty) { buf.dirty = dirty; hooks.onDirty(cur, dirty); }
      if (u.transactions.some((t) => t.docChanged && !t.annotation(fromDisk))) hooks.onType(cur);
    }
    if (u.docChanged || u.selectionSet) cursor();
  });
  const extensions: Extension = [
    lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter(), drawSelection(), dropCursor(),
    EditorState.allowMultipleSelections.of(true), indentOnInput(), syntaxHighlighting(classHighlighter), bracketMatching(), closeBrackets(),
    rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
    keymap.of([{ key: "Mod-s", preventDefault: true, run: () => { hooks.onSave(); return true; } }, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
    flashField, langPart.of([]), diffPart.of([]), listener,
  ];
  const blank = () => EditorState.create({ doc: "", extensions: [EditorState.readOnly.of(true)] });
  const view = new EditorView({ parent, state: blank() });

  const stateOf = (path: string) => (path === cur ? view.state : bufs.get(path)?.state);
  /** Changes a file's state, shown or not. */
  const apply = (path: string, spec: TransactionSpec) => {
    const buf = bufs.get(path);
    if (!buf) return;
    if (path === cur) view.dispatch(spec); else buf.state = buf.state.update(spec).state;
  };
  const cursor = () => {
    if (!cur) return;
    const sel = view.state.selection.main, line = view.state.doc.lineAt(sel.head);
    hooks.onCursor(cur, line.number, sel.head - line.from + 1, sel.to - sel.from);
  };
  const flash = (path: string, marks: Mark[]) => {
    const buf = bufs.get(path);
    if (!buf || !marks.length) return;
    apply(path, { effects: flashNow.of(marks) });
    buf.flashAt = Date.now();
    if (path === cur) { clearTimeout(flashTimer); flashTimer = window.setTimeout(() => { if (cur === path) view.dispatch({ effects: flashNow.of(null) }); }, FLASH_MS); }
  };

  return {
    /** A file's text as it is on disk: makes its state (or starts it over). Says which language it took it for. */
    set(path: string, text: string): string {
      const desc = LanguageDescription.matchFilename(languages, path.split("/").pop() || path);
      const state = EditorState.create({ doc: lf(text), extensions });
      const buf: Buf = { state, base: state.doc, eol: /\r\n/.test(text) ? "\r\n" : "\n", bom: text.startsWith(BOM), original: null, flashAt: 0, dirty: false, lang: desc?.name || "" };
      bufs.set(path, buf);
      if (path === cur) { view.setState(state); cursor(); }
      // The language's grammar is a part of its own, fetched the first time a file of that kind is opened.
      if (desc) desc.load().then((support) => { if (bufs.get(path) === buf) apply(path, { effects: langPart.reconfigure(support) }); }).catch(() => { /* shown plain */ });
      return buf.lang;
    },
    has: (path: string) => bufs.has(path),
    /** Shows one of the files (null: none). The one shown before keeps its place. */
    show(path: string | null) {
      if (path === cur) return;
      const was = cur && bufs.get(cur);
      if (was) { was.state = view.state; was.scroll = view.scrollSnapshot(); }
      clearTimeout(flashTimer);
      const buf = path ? bufs.get(path) : undefined;
      cur = buf ? path : null;
      if (!buf) { view.setState(blank()); return; }
      // A highlight that ran out while the file wasn't looked at isn't played again.
      if (buf.flashAt && Date.now() - buf.flashAt > FLASH_MS) { buf.state = buf.state.update({ effects: flashNow.of(null) }).state; buf.flashAt = 0; }
      view.setState(buf.state);
      if (buf.scroll) view.dispatch({ effects: buf.scroll });
      if (buf.flashAt) flashTimer = window.setTimeout(() => { if (cur === path) view.dispatch({ effects: flashNow.of(null) }); }, FLASH_MS);
      cursor();
    },
    /** The text as it would be saved (with the line ends the file came with). */
    text(path: string): string { const s = stateOf(path), buf = bufs.get(path); return s && buf ? (buf.bom ? BOM : "") + s.doc.sliceString(0, undefined, buf.eol) : ""; },
    /** What's in the editor is what's on disk now. */
    saved(path: string, text: string) {
      const buf = bufs.get(path), s = stateOf(path);
      if (!buf || !s) return;
      buf.base = Text.of(lf(text).split("\n"));
      const dirty = !s.doc.eq(buf.base);
      if (dirty !== buf.dirty) { buf.dirty = dirty; hooks.onDirty(path, dirty); }
    },
    /** The file changed on disk: its new text goes in where the old differs, so the view stays where it is; the lines
     *  that changed light up (`show`). */
    replace(path: string, text: string, show: boolean): number {
      const buf = bufs.get(path), s = stateOf(path);
      let first = 0;
      if (!buf || !s) return 0;
      const next = lf(text), old = s.doc.toString();
      buf.eol = /\r\n/.test(text) ? "\r\n" : "\n"; buf.bom = text.startsWith(BOM);
      if (old !== next) {
        const max = Math.min(old.length, next.length);
        let a = 0, z = 0;
        while (a < max && old.charCodeAt(a) === next.charCodeAt(a)) a++;
        while (z < max - a && old.charCodeAt(old.length - 1 - z) === next.charCodeAt(next.length - 1 - z)) z++;
        const before = s.doc;
        apply(path, { changes: { from: a, to: old.length - z, insert: next.slice(a, next.length - z) }, annotations: [fromDisk.of(true), Transaction.addToHistory.of(false)] });
        const now = stateOf(path)!.doc;
        first = now.lineAt(Math.min(a, now.length)).number;
        if (show) {
          const marks: Mark[] = [];
          for (const c of Chunk.build(before, now, { scanLimit: 800, timeout: 150 })) {
            if (c.fromB >= c.toB) continue; // (only taken out: nothing to light up)
            const first = now.lineAt(Math.min(c.fromB, now.length)).number, last = now.lineAt(Math.min(c.endB, now.length)).number;
            for (let n = first; n <= last && marks.length < 4000; n++) marks.push({ line: n, kind: c.fromA >= c.toA ? "add" : "chg" });
          }
          flash(path, marks);
        }
      }
      buf.base = stateOf(path)!.doc;
      if (buf.dirty) { buf.dirty = false; hooks.onDirty(path, false); }
      return first;
    },
    /** Goes to a line of the file shown (in the middle of the view), and points at it for a moment. */
    reveal(path: string, line: number, point = true) {
      if (path !== cur) return;
      const doc = view.state.doc, at = doc.line(Math.max(1, Math.min(doc.lines, Math.round(line) || 1)));
      view.dispatch({ selection: { anchor: at.from }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) });
      if (point) flash(path, [{ line: at.number, kind: "at" }]);
    },
    /** Shows what changed against `original` (git's last commit) in the text itself, or stops showing it (null). */
    diff(path: string, original: string | null) {
      const buf = bufs.get(path);
      if (!buf || buf.original === original) return;
      buf.original = original;
      apply(path, { effects: diffPart.reconfigure(original == null ? [] : unifiedMergeView({ original: lf(original), mergeControls: false, gutter: true, collapseUnchanged: { margin: 3, minSize: 8 } })) });
    },
    /** Where the first change is (for jumping there when the changes are opened). */
    firstChange(path: string): number {
      const buf = bufs.get(path), s = stateOf(path);
      if (!buf || !s || buf.original == null) return 1;
      const c = Chunk.build(Text.of(lf(buf.original).split("\n")), s.doc, { scanLimit: 800, timeout: 150 })[0];
      return c ? s.doc.lineAt(Math.min(c.fromB, s.doc.length)).number : 1;
    },
    drop(path: string) { if (path === cur) { cur = null; view.setState(blank()); } bufs.delete(path); },
    /** A file got another name: its state goes with it. */
    rename(from: string, to: string) {
      const buf = bufs.get(from);
      if (!buf) return;
      if (from === cur) { buf.state = view.state; cur = to; }
      bufs.delete(from); bufs.set(to, buf);
    },
    focus: () => view.focus(),
    find: () => { if (cur) openSearchPanel(view); },
    destroy: () => { clearTimeout(flashTimer); view.destroy(); },
  };
}
export type Pane = ReturnType<typeof createPane>;
