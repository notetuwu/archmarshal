// The editor of code mode: CodeMirror 6, as a part of the page of its own (CodeSpace.tsx loads it when the first file
// is opened). Every open file keeps its own state (text, undo, cursor, scroll), whether it's shown or not; each group
// of tabs has one editor (a "view") that shows one of them at a time, so going from tab to tab, or moving a tab to
// another group, loses nothing. Its look is all in styles.css, from the theme's variables.
//
// The keys that do something to the text are commands (../commands.ts): the person can change them, and the command
// palette lists them. CodeMirror's own keymaps keep only the keys that aren't (arrows, Home, Backspace, undo…). The
// language servers (lsp.ts) give completion, problems, hover and the like to the files they understand.
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  Text,
  Transaction,
  type Extension,
  type TransactionSpec,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  type Command,
  type DecorationSet,
  type KeyBinding,
} from "@codemirror/view";
import {
  addCursorAbove,
  addCursorBelow,
  copyLineDown,
  copyLineUp,
  cursorMatchingBracket,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  indentWithTab,
  insertBlankLine,
  moveLineDown,
  moveLineUp,
  selectLine,
  selectParentSyntax,
  toggleBlockComment,
  toggleComment,
} from "@codemirror/commands";
import {
  LanguageDescription,
  bracketMatching,
  foldAll,
  foldCode,
  foldGutter,
  foldKeymap,
  indentOnInput,
  getIndentation,
  indentString,
  syntaxHighlighting,
  unfoldAll,
  unfoldCode,
} from "@codemirror/language";
import {
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap, completionKeymap, startCompletion } from "@codemirror/autocomplete";
import { lintKeymap, nextDiagnostic, openLintPanel, previousDiagnostic } from "@codemirror/lint";
import { showSignatureHelp } from "./ext/hover";
import { Chunk, unifiedMergeView } from "@codemirror/merge";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";
import i18n from "i18next";
import { onLanguage } from "../i18n";
import { setEditorCommands, setFindView } from "../commands";
import { changeMarks, setHead } from "./cm-changes";
import { createLsp, type LspInfo, type LspReach, type Problem } from "./lsp";
import { fileOf, hostOf } from "./ext/shared";
import { errorLens } from "./ext/errorLens";
import { links } from "./ext/links";
import { contextMenu } from "./ext/contextMenu";
import { snippets } from "./ext/snippets";
import { inlineAi } from "./ext/inlineAi";
import { codeTheme } from "./ext/codeTheme";
import { peek } from "./ext/peek";
import { scrollbar } from "./ext/scrollbar";
import { indentGuides } from "./ext/indentGuides";
import { inlineAsk } from "./ext/inlineAsk";
import { kindGlyph } from "./ext/completion";
import { blame } from "./ext/blame";

export interface EditorHooks {
  /** The file now differs from what was saved, or is the same again. */
  onDirty: (path: string, dirty: boolean) => void;
  /** Where the cursor is in a file that's shown (1-based), and how many characters are selected. */
  onCursor: (path: string, line: number, col: number, selected: number) => void;
  /** The person changed the text themselves (not a reload from disk). */
  onType: (path: string) => void;
  /** The text changed, by the person or from the disk. */
  onChange: (path: string) => void;
  /** The person went into a file's editor. */
  onFocus: (path: string) => void;
  /** The folder a file is in and its path there; a file on disk as the view names it (null: not in its folders). */
  locate: (path: string) => { root: string; rel: string } | null;
  nameOf: (abs: string) => string | null;
  /** Opens a file in a tab and brings it to the front (a definition in another file). */
  display: (path: string) => void;
  /** Opens a file in a tab and goes to a place in it. */
  openAt: (path: string, at?: { line: number; col?: number; endCol?: number }) => void;
  /** What a file's language server is doing changed (the status bar). */
  onLsp: () => void;
  /** A short note for the person (`ok`: news that something was done, not a warning). */
  say: (text: string, ok?: boolean) => void;
  /** Whether a file is kept from the model (the project's patterns). */
  hidden: (path: string) => boolean;
  /** The cursor jumped in a file (to a definition, or more than 10 lines): where it was (navHistory.ts). */
  onJump?: (path: string, from: { line: number; col: number }) => void;
}
/** How many lines the cursor has to move for the move to be remembered as a place to go back to (as VS Code). */
const JUMP_LINES = 10;

/** Replace: a find field opens with the field to replace in. */
const openReplace: Command = (view) => {
  openSearchPanel(view);
  requestAnimationFrame(() => {
    const f = view.dom.querySelector<HTMLInputElement>(".cm-search input[name=replace]");
    f?.focus();
    f?.select();
  });
  return true;
};
/** A new line above the cursor's, indented like it. */
const insertLineAbove: Command = (view) => {
  if (view.state.readOnly) return false;
  const st = view.state;
  view.dispatch(
    st.changeByRange((r) => {
      const line = st.doc.lineAt(r.head),
        ind = indentString(st, getIndentation(st, line.from) ?? /^\s*/.exec(line.text)![0].length);
      return {
        changes: { from: line.from, insert: `${ind}${st.lineBreak}` },
        range: EditorSelection.cursor(line.from + ind.length),
      };
    }),
    { scrollIntoView: true, userEvent: "input" },
  );
  return true;
};
/** The editor's commands (../commands.ts names them): which of CodeMirror's they are. The language server's are
 *  added per editor (each code view has its own servers). */
const OWN: Record<string, Command> = {
  "editor.find": openSearchPanel,
  "editor.replace": openReplace,
  "editor.goToLine": gotoLine,
  "editor.matchingBracket": cursorMatchingBracket,
  "editor.comment": toggleComment,
  "editor.blockComment": toggleBlockComment,
  "editor.cursorAbove": addCursorAbove,
  "editor.cursorBelow": addCursorBelow,
  "editor.nextMatch": selectNextOccurrence,
  "editor.allMatches": selectSelectionMatches,
  "editor.selectLine": selectLine,
  "editor.expand": selectParentSyntax,
  "editor.moveUp": moveLineUp,
  "editor.moveDown": moveLineDown,
  "editor.copyUp": copyLineUp,
  "editor.copyDown": copyLineDown,
  "editor.deleteLine": deleteLine,
  "editor.lineAfter": insertBlankLine,
  "editor.lineBefore": insertLineAbove,
  "editor.indent": indentMore,
  "editor.outdent": indentLess,
  "editor.fold": foldCode,
  "editor.unfold": unfoldCode,
  "editor.foldAll": foldAll,
  "editor.unfoldAll": unfoldAll,
  "editor.suggest": startCompletion,
  "editor.signature": showSignatureHelp,
  "editor.problems": openLintPanel,
  "editor.nextProblem": nextDiagnostic,
  "editor.prevProblem": previousDiagnostic,
};
/** CodeMirror's keys, without those of the commands above (theirs are the person's to set). */
const owned = new Set<unknown>(Object.values(OWN));
const freeKeys = (list: readonly KeyBinding[]) => list.filter((b) => !owned.has(b.run) && !owned.has(b.shift));
/** Which editor's servers a view belongs to (the language server's commands are run by them). */
const lspOf = new WeakMap<EditorView, ReturnType<typeof createLsp>>();
const lspCommand =
  (name: keyof ReturnType<typeof createLsp>["commands"]): Command =>
  (view) => {
    const l = lspOf.get(view);
    return l ? l.commands[name](view) : false;
  };
setEditorCommands({
  ...OWN,
  "editor.definition": lspCommand("definition"),
  "editor.typeDefinition": lspCommand("typeDefinition"),
  "editor.implementation": lspCommand("implementation"),
  "editor.references": lspCommand("references"),
  "editor.peekDefinition": lspCommand("peekDefinition"),
  "editor.peekImplementation": lspCommand("peekImplementation"),
  "editor.peekReferences": lspCommand("references"),
  "editor.rename": lspCommand("rename"),
  "editor.format": lspCommand("format"),
});
setFindView((el) => EditorView.findFromDOM(el));
/** The middle button held and dragged makes a cursor on each line it passes (as Shift+Alt and the left one does);
 *  this keeps the browser from starting to scroll by itself when it's pressed. */
const noAutoScroll = ViewPlugin.define((view) => {
  const down = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };
  view.scrollDOM.addEventListener("mousedown", down);
  return { destroy: () => view.scrollDOM.removeEventListener("mousedown", down) };
});

/** One line to light up for a moment: added, changed, or "it's here" (follow mode). */
type Mark = { line: number; kind: "add" | "chg" | "at" };
const flashNow = StateEffect.define<Mark[] | null>();
const flashField = StateField.define<DecorationSet>({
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
const fromDisk = Annotation.define<boolean>();
const langPart = new Compartment(),
  diffPart = new Compartment(),
  filePart = new Compartment(),
  lspPart = new Compartment(),
  phrasePart = new Compartment();
/** CodeMirror's own words (the find bar, folding, the lint panel, the merge view's buttons), in the page's language.
 *  The keys are CodeMirror's English phrases; "$" is where it puts a number. */
const cmPhrases = () =>
  EditorState.phrases.of({
    Find: i18n.t("code:cm.find"),
    Replace: i18n.t("code:cm.replace"),
    next: i18n.t("code:cm.next"),
    previous: i18n.t("code:cm.previous"),
    all: i18n.t("code:cm.all"),
    "match case": i18n.t("code:cm.matchCase"),
    regexp: i18n.t("code:cm.regexp"),
    "by word": i18n.t("code:cm.byWord"),
    replace: i18n.t("code:cm.replaceOne"),
    "replace all": i18n.t("code:cm.replaceAll"),
    close: i18n.t("code:cm.close"),
    "current match": i18n.t("code:cm.currentMatch"),
    "on line": i18n.t("code:cm.onLine"),
    "replaced $ matches": i18n.t("code:cm.replacedMatches"),
    "replaced match on line $": i18n.t("code:cm.replacedOnLine"),
    "Go to line": i18n.t("code:cm.goToLine"),
    go: i18n.t("code:cm.go"),
    "Fold line": i18n.t("code:cm.foldLine"),
    "Unfold line": i18n.t("code:cm.unfoldLine"),
    "folded code": i18n.t("code:cm.foldedCode"),
    unfold: i18n.t("code:cm.unfold"),
    to: i18n.t("code:cm.to"),
    "Folded lines": i18n.t("code:cm.foldedLines"),
    "Unfolded lines": i18n.t("code:cm.unfoldedLines"),
    "Control character": i18n.t("code:cm.controlCharacter"),
    "Selection deleted": i18n.t("code:cm.selectionDeleted"),
    Diagnostics: i18n.t("code:cm.diagnostics"),
    "No diagnostics": i18n.t("code:cm.noDiagnostics"),
    Completions: i18n.t("code:cm.completions"),
    Accept: i18n.t("code:cm.accept"),
    Reject: i18n.t("code:cm.reject"),
    "Revert this chunk": i18n.t("code:cm.revertChunk"),
    "$ unchanged lines": i18n.t("code:cm.unchangedLines"),
    "$ more lines": i18n.t("code:cm.moreLines"),
  });
const FLASH_MS = 2400;
const BOM = String.fromCharCode(0xfeff);
/** A file's text as the editor holds it: line ends as "\n", without the byte-order mark (both are put back on saving). */
const lf = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n?/g, "\n");

interface Shown {
  view: EditorView;
  path: string | null;
  timer: number;
}
interface Buf {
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
  const extensions: Extension = [
    lineNumbers(),
    changeMarks,
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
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
    /** Ends this editor's language servers (the code view is gone). */
    destroy() {
      lsp.destroy();
      offLanguage();
    },
    focus(path: string) {
      bufs.get(path)?.at?.view.focus();
    },
    find(path: string) {
      const at = bufs.get(path)?.at;
      if (at) openSearchPanel(at.view);
    },
    /** An editor in `parent`, for one group of tabs: it shows one file at a time. */
    view(parent: HTMLElement) {
      const s: Shown = { view: new EditorView({ parent, state: blank() }), path: null, timer: 0 };
      lspOf.set(s.view, lsp);
      return {
        /** Shows one of the files (null: none). The one shown before keeps its place; a file shown elsewhere comes here. */
        show(path: string | null) {
          if (path === s.path) return;
          release(s);
          const buf = path ? bufs.get(path) : undefined;
          if (!buf || !path) {
            s.view.setState(blank());
            return;
          }
          if (buf.at) {
            const other = buf.at;
            release(other);
            other.view.setState(blank());
          }
          // A highlight that ran out while the file wasn't looked at isn't played again.
          if (buf.flashAt && Date.now() - buf.flashAt > FLASH_MS) {
            buf.state = buf.state.update({ effects: flashNow.of(null) }).state;
            buf.flashAt = 0;
          }
          s.path = path;
          buf.at = s;
          s.view.setState(buf.state);
          if (buf.scroll) s.view.dispatch({ effects: buf.scroll });
          if (buf.flashAt)
            s.timer = window.setTimeout(() => {
              if (s.path === path && buf.at === s) s.view.dispatch({ effects: flashNow.of(null) });
            }, FLASH_MS);
          cursor(s.view);
        },
        destroy() {
          release(s);
          s.view.destroy();
        },
      };
    },
  };
}
export type Editors = ReturnType<typeof createEditors>;
export type EditorView1 = ReturnType<Editors["view"]>;
