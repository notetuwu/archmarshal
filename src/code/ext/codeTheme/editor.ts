// The editor's side of the code colours: each piece of code gets a class for its look in the chosen theme, brackets
// one for their depth, and the editor classes that switch the theme's background on (index.ts says more).
import i18n from "i18next";
import { StateEffect, RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { pick, setEditorCommands } from "../../../commands";
import { fileOf } from "../shared";
import { langFinder, paint } from "./scopes";
import {
  allThemes,
  activeMatcher,
  bracketColours,
  classOf,
  codeTheme as choice,
  onCodeTheme,
  setCodeTheme,
} from "./store";
import "../../css/codetheme.css";

/** Tells an editor to colour its code again (the theme changed). */
const refresh = StateEffect.define<null>();
const live = new Set<EditorView>();
onCodeTheme(() => {
  for (const v of live) v.dispatch({ effects: refresh.of(null) });
});

const marks = new Map<string, Decoration>();
const mark = (cls: string) => {
  let d = marks.get(cls);
  if (!d) marks.set(cls, (d = Decoration.mark({ class: cls })));
  return d;
};

function colour(view: EditorView): DecorationSet {
  const m = activeMatcher();
  if (!m) return Decoration.none;
  const state = view.state,
    tree = syntaxTree(state),
    doc = state.doc;
  const find = langFinder(state, state.facet(fileOf));
  const read = (a: number, b: number) => doc.sliceString(a, b);
  const nb = bracketColours();
  const out = new RangeSetBuilder<Decoration>();
  let last = -1;
  for (const { from, to } of view.visibleRanges) {
    paint(tree, from, to, read, find, (a, b, stack, bracket) => {
      if (a < last) a = last;
      if (b <= a) return;
      let cls = classOf(m.look(stack));
      if (bracket !== -1 && nb) cls = `${cls} ${bracket === -2 ? "ct-bx" : `ct-b${bracket % nb}`}`.trim();
      if (cls) {
        out.add(a, b, mark(cls));
        last = b;
      }
    });
  }
  return out.finish();
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(readonly view: EditorView) {
      live.add(view);
      this.decorations = colour(view);
    }
    update(u: ViewUpdate) {
      const again = u.transactions.some((tr) => tr.effects.some((e) => e.is(refresh)));
      if (again || u.docChanged || u.viewportChanged || syntaxTree(u.state) !== syntaxTree(u.startState))
        this.decorations = colour(u.view);
    }
    destroy() {
      live.delete(this.view);
    }
  },
  { decorations: (p) => p.decorations },
);

/** The editor's classes: ct-on while a theme colours the code, ct-surface while its background comes with it. */
const attrs = EditorView.editorAttributes.of(() => {
  const m = activeMatcher();
  if (!m) return null;
  return { class: `ct-on${choice().surface ? ` ct-surface ct-${m.kind}` : ""}` };
});

export const codeTheme: Extension = [plugin, attrs];

/** The palette's way to pick the code colours. */
async function pickTheme(view: EditorView) {
  const now = choice().id;
  const items = [
    { label: i18n.t("codeTools:themes.app"), description: now ? "" : i18n.t("codeTools:themes.inUse"), id: "" },
    ...allThemes().map((t) => ({
      label: t.name,
      description: [
        t.kind === "dark" ? i18n.t("codeTools:themes.dark") : i18n.t("codeTools:themes.light"),
        ...(t.own ? [i18n.t("codeTools:themes.custom")] : []),
        ...(t.id === now ? [i18n.t("codeTools:themes.inUse")] : []),
      ].join(" · "),
      id: t.id,
    })),
  ];
  const got = await pick(i18n.t("codeTools:themes.pickTitle"), items);
  if (got) setCodeTheme({ id: (got as (typeof items)[number]).id });
  view.focus();
}
setEditorCommands({
  "editor.codeTheme": (view) => {
    void pickTheme(view);
    return true;
  },
});
