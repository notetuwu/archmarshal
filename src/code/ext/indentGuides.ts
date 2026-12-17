// Indent guides, as VS Code draws them: a thin line down each level of a line's indentation (by the file's indent
// indent step, found from the file itself as VS Code does; tabs counted to their tab stops), carried through the blank lines inside a block, and the guide of the block
// the cursor is in a little brighter. Only the lines on screen are worked out. Each line gets its number of levels
// (and the bright one's level) as variables in its style; indentguides.css draws them behind the text with one
// pseudo-element each, so selecting, the problems after a line and a suggestion's faded text are untouched. With a
// code theme's background on, the theme's own guide colours are used. "Show or hide the indent guides" in the
// palette switches them off and on for every editor (remembered in the browser).
import i18n from "i18next";
import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  countColumn,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { getIndentUnit } from "@codemirror/language";
import { setEditorCommands } from "../../commands";
import { kept } from "../files";
import { hostOf } from "./shared";
import { activeMatcher, codeTheme as choice, onCodeTheme } from "./codeTheme-store";

// ---- On or off ----
const KEY = "cs-indent-guides";
let on = kept.get<boolean>(KEY, true) !== false;
/** Nothing but a reason to work the guides out again. */
const redraw = StateEffect.define<null>();

// ---- A code theme's guide colours, on the page's root while one is on (codeTheme-data.ts has them) ----
function themeColours() {
  const m = activeMatcher(),
    root = document.documentElement.style;
  const g = m && choice().surface ? m.ui : null;
  if (g?.guide) root.setProperty("--ct-guide", g.guide);
  else root.removeProperty("--ct-guide");
  if (g?.guideActive) root.setProperty("--ct-guide-on", g.guideActive);
  else root.removeProperty("--ct-guide-on");
}
themeColours();
onCodeTheme(themeColours);

// ---- How deep each line is ----
/** The file's own indent step in columns, found as VS Code finds it (the editor's indent unit says only what Tab
 *  puts in, 2 spaces unless told otherwise, so a file indented by 4 would get twice the guides): from its first
 *  thousand lines, tabs when most lines start with one, else the most common step between one line's indentation
 *  and the next (steps of 1 are alignment, like a doc comment's " *", and don't count). */
function detectUnit(state: EditorState): number {
  const doc = state.doc,
    steps = new Map<number, number>();
  let tabs = 0,
    spaced = 0,
    prev = 0;
  for (let n = 1, seen = 0; n <= doc.lines && seen < 1000; n++) {
    const text = doc.line(n).text;
    const lead = /^[ \t]*/.exec(text)![0];
    if (lead.length === text.length) continue; // (blank)
    seen++;
    if (lead.includes("\t")) {
      tabs++;
      prev = -1;
      continue;
    }
    if (lead.length) spaced++;
    if (prev >= 0) {
      const d = Math.abs(lead.length - prev);
      if (d >= 2 && d <= 8) steps.set(d, (steps.get(d) || 0) + 1);
    }
    prev = lead.length;
  }
  if (tabs > spaced) return state.tabSize;
  let best = 0,
    most = 0;
  for (const [d, c] of steps)
    if (c > most || (c === most && d < best)) {
      best = d;
      most = c;
    }
  return best || Math.max(1, getIndentUnit(state));
}
/** The step, found again when the text changes (cheap: a thousand lines at most). */
const unitField = StateField.define<number>({
  create: detectUnit,
  update: (v, tr) => (tr.docChanged || tr.reconfigured ? detectUnit(tr.state) : v),
});

/** How many lines up and down a blank line looks for one with text (past that it gets no guides). */
const REACH = 400;
/** How far the bright guide's block is followed up and down from the cursor. */
const BLOCK_REACH = 3000;

/** A line's levels, worked out once per pass. A blank line takes them from the lines with text around it, as VS
 *  Code does: the same as they have when they're alike, else one deeper than the shallower of them. */
class Levels {
  memo = new Map<number, number>();
  unit: number;
  tab: number;
  constructor(readonly state: EditorState) {
    this.unit = state.field(unitField);
    this.tab = state.tabSize;
  }
  /** The indentation of a line with text, in columns (-1: blank). */
  cols(n: number): number {
    const text = this.state.doc.line(n).text;
    let i = 0;
    while (i < text.length && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++;
    return i === text.length ? -1 : countColumn(text, this.tab, i);
  }
  of(n: number): number {
    let v = this.memo.get(n);
    if (v != null) return v;
    const c = this.cols(n);
    if (c >= 0) v = Math.ceil(c / this.unit);
    else {
      const doc = this.state.doc;
      let up = -1,
        down = -1;
      for (let k = n - 1; k >= 1 && k >= n - REACH; k--) {
        const x = this.cols(k);
        if (x >= 0) {
          up = Math.ceil(x / this.unit);
          break;
        }
      }
      for (let k = n + 1; k <= doc.lines && k <= n + REACH; k++) {
        const x = this.cols(k);
        if (x >= 0) {
          down = Math.ceil(x / this.unit);
          break;
        }
      }
      v = up < 0 || down < 0 ? 0 : up === down ? up : Math.min(up, down) + 1;
    }
    this.memo.set(n, v);
    return v;
  }
}

/** The bright guide: its level (0 is the first column) and the lines it runs over (null: none). As VS Code does:
 *  on a line that opens a deeper block, that block's guide; elsewhere the guide of the block the line is in. */
function activeGuide(lv: Levels, line: number): { level: number; from: number; to: number } | null {
  const doc = lv.state.doc,
    here = lv.of(line);
  const next = line < doc.lines ? lv.of(line + 1) : 0;
  let level: number, from: number, to: number;
  if (next > here) {
    level = here;
    from = to = line + 1;
  } else if (here > 0) {
    level = here - 1;
    from = to = line;
  } else return null;
  while (from - 1 >= 1 && line - from < BLOCK_REACH && lv.of(from - 1) > level) from--;
  while (to + 1 <= doc.lines && to - line < BLOCK_REACH && lv.of(to + 1) > level) to++;
  return { level, from, to };
}

const decos = new Map<string, Decoration>();
const deco = (n: number, active: number) => {
  const k = `${n}:${active}`;
  let d = decos.get(k);
  if (!d)
    decos.set(
      k,
      (d = Decoration.line({
        class: active >= 0 ? "cs-ig cs-ig-a" : "cs-ig",
        attributes: { style: active >= 0 ? `--ig-n:${n};--ig-a:${active}` : `--ig-n:${n}` },
      })),
    );
  return d;
};

function build(view: EditorView): DecorationSet {
  if (!on) return Decoration.none;
  const state = view.state,
    doc = state.doc,
    lv = new Levels(state);
  const head = doc.lineAt(state.selection.main.head).number;
  const act = activeGuide(lv, head);
  const out = new RangeSetBuilder<Decoration>();
  let last = 0;
  for (const { from, to } of view.visibleRanges) {
    for (let n = Math.max(doc.lineAt(from).number, last + 1), end = doc.lineAt(to).number; n <= end; n++) {
      last = n;
      const levels = lv.of(n);
      if (!levels) continue;
      const a = act && n >= act.from && n <= act.to && act.level < levels ? act.level : -1;
      out.add(doc.line(n).from, doc.line(n).from, deco(levels, a));
    }
  }
  return out.finish();
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    /** The cursor's line when the guides were last worked out. */
    line = 0;
    timer = 0;
    constructor(readonly view: EditorView) {
      this.decorations = this.rebuild();
    }
    rebuild() {
      this.line = this.view.state.doc.lineAt(this.view.state.selection.main.head).number;
      return build(this.view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.transactions.some((t) => t.reconfigured || t.effects.some((e) => e.is(redraw)))
      ) {
        clearTimeout(this.timer);
        this.timer = 0;
        this.decorations = this.rebuild();
        return;
      }
      if (!u.selectionSet || u.state.doc.lineAt(u.state.selection.main.head).number === this.line) return;
      // The bright guide follows the cursor to another line; while a selection is dragged with the mouse, only once it
      // rests a moment (moving it on every move of the mouse restyled the lines and made dragging lag).
      if (!u.transactions.some((t) => t.isUserEvent("select.pointer"))) {
        clearTimeout(this.timer);
        this.timer = 0;
        this.decorations = this.rebuild();
        return;
      }
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.view.dispatch({ effects: redraw.of(null) });
      }, 150);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
  { decorations: (p) => p.decorations },
);

/** The width of a level, for the stylesheet (the indent unit, in the font's character widths). */
const unitWidth = EditorView.editorAttributes.compute([unitField], (state) => ({
  style: `--ig-unit: ${state.field(unitField)}ch`,
}));

setEditorCommands({
  "editor.indentGuides": (view) => {
    on = !on;
    kept.set(KEY, on);
    for (const dom of document.querySelectorAll<HTMLElement>(".cm-editor"))
      EditorView.findFromDOM(dom)?.dispatch({ effects: redraw.of(null) });
    view.state
      .facet(hostOf)
      ?.say(on ? i18n.t("codeTools:indentGuides.onToast") : i18n.t("codeTools:indentGuides.offToast"), true);
    return true;
  },
});

export const indentGuides: Extension = [unitField, plugin, unitWidth];
