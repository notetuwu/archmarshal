// The editor of code mode: CodeMirror 6, as a part of the page of its own (CodeSpace.tsx loads it when the first file
// is opened). Every open file keeps its own state (text, undo, cursor, scroll), whether it's shown or not; each group
// of tabs has one editor (a "view") that shows one of them at a time, so going from tab to tab, or moving a tab to
// another group, loses nothing. Its look is all in codespace.css, from the theme's variables.
import { Annotation, Compartment, EditorState, Facet, StateEffect, StateField, Text, Transaction, type Extension, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, crosshairCursor, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection, type DecorationSet } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { LanguageDescription, bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { Chunk, unifiedMergeView } from "@codemirror/merge";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";
import { changeMarks, setHead } from "./cm-changes";

export interface EditorHooks {
  /** The file now differs from what was saved, or is the same again. */
  onDirty: (path: string, dirty: boolean) => void;
  /** Where the cursor is in a file that's shown (1-based), and how many characters are selected. */
  onCursor: (path: string, line: number, col: number, selected: number) => void;
  /** Ctrl+S in a file. */
  onSave: (path: string) => void;
  /** The person changed the text themselves (not a reload from disk). */
  onType: (path: string) => void;
  /** The text changed, by the person or from the disk. */
  onChange: (path: string) => void;
  /** The person went into a file's editor. */
  onFocus: (path: string) => void;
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
/** Which file a state is of (so what happens in an editor is known by the file's name, wherever it's shown). */
const fileOf = Facet.define<string, string>({ combine: (v) => v[0] || "" });
const langPart = new Compartment(), diffPart = new Compartment(), filePart = new Compartment();
const FLASH_MS = 2400;
const BOM = String.fromCharCode(0xfeff);
/** A file's text as the editor holds it: line ends as "\n", without the byte-order mark (both are put back on saving). */
const lf = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, "\n");

interface Shown { view: EditorView; path: string | null; timer: number }
interface Buf { state: EditorState; base: Text; eol: string; bom: boolean; scroll?: StateEffect<unknown>; original: string | null; head: string | null; marked: string | null; flashAt: number; dirty: boolean; lang: string; at: Shown | null }

export function createEditors(hooks: EditorHooks) {
  const bufs = new Map<string, Buf>();
  const cursor = (view: EditorView) => {
    const path = view.state.facet(fileOf);
    if (!path) return;
    const sel = view.state.selection.main, line = view.state.doc.lineAt(sel.head);
    hooks.onCursor(path, line.number, sel.head - line.from + 1, sel.to - sel.from);
  };
  const listener = EditorView.updateListener.of((u) => {
    const path = u.state.facet(fileOf), buf = bufs.get(path);
    if (!buf) return;
    if (u.docChanged) hooks.onChange(path);
    // (A reload from disk says itself whether anything is unsaved, once the new text is what's saved.)
    if (u.docChanged && u.transactions.some((t) => t.docChanged && !t.annotation(fromDisk))) {
      const dirty = !u.state.doc.eq(buf.base);
      if (dirty !== buf.dirty) { buf.dirty = dirty; hooks.onDirty(path, dirty); }
      hooks.onType(path);
    }
    if (u.focusChanged && u.view.hasFocus) hooks.onFocus(path);
    if (u.docChanged || u.selectionSet || (u.focusChanged && u.view.hasFocus)) cursor(u.view);
  });
  const extensions: Extension = [
    lineNumbers(), changeMarks, highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter(), drawSelection(), dropCursor(),
    EditorState.allowMultipleSelections.of(true), indentOnInput(), syntaxHighlighting(classHighlighter), bracketMatching(), closeBrackets(),
    rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
    keymap.of([{ key: "Mod-s", preventDefault: true, run: (v) => { hooks.onSave(v.state.facet(fileOf)); return true; } }, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
    flashField, langPart.of([]), diffPart.of([]), listener,
  ];
  const blank = () => EditorState.create({ doc: "", extensions: [EditorState.readOnly.of(true)] });

  const stateOf = (path: string) => { const buf = bufs.get(path); return buf ? (buf.at ? buf.at.view.state : buf.state) : undefined; };
  /** Changes a file's state, shown or not. */
  const apply = (path: string, spec: TransactionSpec) => {
    const buf = bufs.get(path);
    if (!buf) return;
    if (buf.at) buf.at.view.dispatch(spec); else buf.state = buf.state.update(spec).state;
  };
  const flash = (path: string, marks: Mark[]) => {
    const buf = bufs.get(path);
    if (!buf || !marks.length) return;
    apply(path, { effects: flashNow.of(marks) });
    buf.flashAt = Date.now();
    const at = buf.at;
    if (at) { clearTimeout(at.timer); at.timer = window.setTimeout(() => { if (at.path === path && bufs.get(path)?.at === at) at.view.dispatch({ effects: flashNow.of(null) }); }, FLASH_MS); }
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
    if (buf && buf.at === s) { buf.state = s.view.state; buf.scroll = s.view.scrollSnapshot(); buf.at = null; }
    clearTimeout(s.timer);
    s.path = null;
  };

  return {
    /** A file's text as it is on disk: makes its state (or starts it over). `name`: the file's name when `path` isn't
     *  one (a file as a commit left it); `readOnly`: not to be changed. Says which language it took it for. */
    set(path: string, text: string, o: { name?: string; readOnly?: boolean } = {}): string {
      const desc = LanguageDescription.matchFilename(languages, (o.name || path).split("/").pop() || path);
      const state = EditorState.create({ doc: lf(text), extensions: [extensions, filePart.of(fileOf.of(path)), o.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []] });
      const was = bufs.get(path);
      const buf: Buf = { state, base: state.doc, eol: /\r\n/.test(text) ? "\r\n" : "\n", bom: text.startsWith(BOM), original: null, head: null, marked: null, flashAt: 0, dirty: false, lang: desc?.name || "", at: was?.at || null };
      bufs.set(path, buf);
      if (buf.at) { buf.at.view.setState(state); cursor(buf.at.view); }
      // The language's grammar is a part of its own, fetched the first time a file of that kind is opened.
      if (desc) desc.load().then((support) => { if (bufs.get(path) === buf) apply(path, { effects: langPart.reconfigure(support) }); }).catch(() => { /* shown plain */ });
      return buf.lang;
    },
    has: (path: string) => bufs.has(path),
    shown: (path: string) => !!bufs.get(path)?.at,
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
     *  that changed light up (`show`). Says the first line that changed (0: none). */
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
            const from = now.lineAt(Math.min(c.fromB, now.length)).number, to = now.lineAt(Math.min(c.endB, now.length)).number;
            for (let n = from; n <= to && marks.length < 4000; n++) marks.push({ line: n, kind: c.fromA >= c.toA ? "add" : "chg" });
          }
          flash(path, marks);
        }
      }
      buf.base = stateOf(path)!.doc;
      if (buf.dirty) { buf.dirty = false; hooks.onDirty(path, false); }
      return first;
    },
    /** Goes to a line of a file that is shown (in the middle of the view), and points at it for a moment. */
    reveal(path: string, line: number, point = true) {
      const at = bufs.get(path)?.at;
      if (!at) return;
      const doc = at.view.state.doc, l = doc.line(Math.max(1, Math.min(doc.lines, Math.round(line) || 1)));
      at.view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: "center" }) });
      if (point) flash(path, [{ line: l.number, kind: "at" }]);
    },
    /** Shows what changed against `original` (git's last commit) in the text itself, or stops showing it (null). */
    diff(path: string, original: string | null) {
      const buf = bufs.get(path);
      if (!buf || buf.original === original) return;
      buf.original = original;
      apply(path, { effects: diffPart.reconfigure(original == null ? [] : unifiedMergeView({ original: lf(original), mergeControls: false, gutter: true, collapseUnchanged: { margin: 3, minSize: 8 } })) });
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
      const buf = bufs.get(path), s = stateOf(path);
      if (!buf || !s || buf.original == null) return 1;
      const c = Chunk.build(Text.of(lf(buf.original).split("\n")), s.doc, { scanLimit: 800, timeout: 150 })[0];
      return c ? s.doc.lineAt(Math.min(c.fromB, s.doc.length)).number : 1;
    },
    drop(path: string) { const buf = bufs.get(path); if (buf?.at) { const at = buf.at; release(at); at.view.setState(blank()); } bufs.delete(path); },
    /** A file got another name: its state goes with it. */
    rename(from: string, to: string) {
      const buf = bufs.get(from);
      if (!buf || from === to) return;
      bufs.delete(from); bufs.set(to, buf);
      if (buf.at) buf.at.path = to;
      apply(to, { effects: filePart.reconfigure(fileOf.of(to)) });
    },
    focus(path: string) { bufs.get(path)?.at?.view.focus(); },
    find(path: string) { const at = bufs.get(path)?.at; if (at) openSearchPanel(at.view); },
    /** An editor in `parent`, for one group of tabs: it shows one file at a time. */
    view(parent: HTMLElement) {
      const s: Shown = { view: new EditorView({ parent, state: blank() }), path: null, timer: 0 };
      return {
        /** Shows one of the files (null: none). The one shown before keeps its place; a file shown elsewhere comes here. */
        show(path: string | null) {
          if (path === s.path) return;
          release(s);
          const buf = path ? bufs.get(path) : undefined;
          if (!buf || !path) { s.view.setState(blank()); return; }
          if (buf.at) { const other = buf.at; release(other); other.view.setState(blank()); }
          // A highlight that ran out while the file wasn't looked at isn't played again.
          if (buf.flashAt && Date.now() - buf.flashAt > FLASH_MS) { buf.state = buf.state.update({ effects: flashNow.of(null) }).state; buf.flashAt = 0; }
          s.path = path; buf.at = s;
          s.view.setState(buf.state);
          if (buf.scroll) s.view.dispatch({ effects: buf.scroll });
          if (buf.flashAt) s.timer = window.setTimeout(() => { if (s.path === path && buf.at === s) s.view.dispatch({ effects: flashNow.of(null) }); }, FLASH_MS);
          cursor(s.view);
        },
        destroy() { release(s); s.view.destroy(); },
      };
    },
  };
}
export type Editors = ReturnType<typeof createEditors>;
export type EditorView1 = ReturnType<Editors["view"]>;
