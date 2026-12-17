// Indent guides, as VS Code draws them: a thin line down each level of a line's indentation (by the file's indent
// indent step, found from the file itself as VS Code does; tabs counted to their tab stops), carried through the blank lines inside a block, and the guide of the block
// the cursor is in a little brighter. Only the lines on screen are worked out. Each line gets its number of levels
// (and the bright one's level) as variables in its style; indentguides.css draws them behind the text with one
// pseudo-element each, so selecting, the problems after a line and a suggestion's faded text are untouched. With a
// code theme's background on, the theme's own guide colours are used. "Show or hide the indent guides" in the
// palette switches them off and on for every editor (remembered in the browser).
import i18n from "i18next";
import { RangeSetBuilder, StateEffect, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { setEditorCommands } from "../../commands";
import { kept } from "../files";
import { hostOf } from "./shared";
import { activeMatcher, codeTheme as choice, onCodeTheme } from "./codeTheme/store";
import { Levels, activeGuide, unitField } from "./indentGuides-levels";

// ---- On or off ----
const KEY = "cs-indent-guides";
let on = kept.get<boolean>(KEY, true) !== false;
/** Nothing but a reason to work the guides out again. */
const redraw = StateEffect.define<null>();

// ---- A code theme's guide colours, on the page's root while one is on (codeTheme/data.ts has them) ----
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
