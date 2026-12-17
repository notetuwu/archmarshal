// Ctrl held over a name: when the name has a definition, it's underlined and the pointer becomes a hand, so it's
// plain what a click will do (as in VS Code): on a use of the name it goes to the definition; on the definition itself
// it shows where the name is used (the references, in a peek). Its tooltip says which. The file's language server is
// asked a moment after the pointer comes to rest on a name (textDocument/definition); the answer is dropped when the
// pointer went on meanwhile. The underline goes when Ctrl is let go, the pointer leaves the name or the editor, the
// text changes or scrolls. Ctrl+click itself is the command "editor.definition" (which, on a definition, shows the
// references), with the cursor put where the click was. Its look is in ../css/links.css.
import i18n from "i18next";
import { StateEffect, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { run } from "../../commands";
import { judge, locsOf, spotAt } from "./here";

type Span = { from: number; to: number };
/** The underlined name, and whether it's the name's own definition (a click shows its references). */
type Link = Span & { atDef: boolean; name: string; quoted: boolean };
const setLink = StateEffect.define<Link | null>();
const linkMark = (l: Link) =>
  Decoration.mark({
    class: "cs-link",
    attributes: {
      title: l.atDef
        ? i18n.t("codeTools:links.referencesTip", { name: l.name })
        : l.quoted
          ? i18n.t("codeTools:links.openTip")
          : i18n.t("codeTools:links.definitionTip", { name: l.name }),
    },
  });
/** How long the pointer rests on a name before the server is asked. */
const REST_MS = 90;
/** Ctrl (Cmd on a Mac) alone: with Alt it adds a cursor, with Shift it stretches the selection. */
const held = (e: MouseEvent | KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
/** The file's language server, when it's there and connected. */
const serverOf = (view: EditorView) => {
  const p = LSPPlugin.get(view);
  return p && p.client.connected ? p : null;
};
/** The name at a place on the screen, when the pointer is on the name itself; null for anything else. */
function nameAt(view: EditorView, at: { x: number; y: number }): { pos: number; word: Span } | null {
  if (!view.contentDOM.contains(document.elementFromPoint(at.x, at.y))) return null;
  const pos = view.posAtCoords(at),
    word = pos == null ? null : view.state.wordAt(pos);
  // (Past the end of a line, or under the last one, the nearest place is a name the pointer isn't on.)
  const a = word && view.coordsAtPos(word.from, 1),
    b = word && view.coordsAtPos(word.to, -1);
  if (
    pos == null ||
    !word ||
    !a ||
    !b ||
    at.y < a.top - 1 ||
    at.y > b.bottom + 1 ||
    (a.top === b.top && (at.x < a.left - 1 || at.x > b.right + 1))
  )
    return null;
  // (A word of the language itself, like "const": some servers answer for it with the name it introduces, but it
  // isn't a name. Nor is a word in a comment. A string can lead somewhere: a module's path to its file.)
  const kind = spotAt(view.state, word.from).kind;
  if (kind === "keyword" || kind === "comment") return null;
  return { pos, word: { from: word.from, to: word.to } };
}

const hover = ViewPlugin.fromClass(
  class {
    deco: DecorationSet = Decoration.none;
    /** The name that is underlined. */
    shown: Span | null = null;
    /** The name the pointer is on: asked about, or answered (so it's asked once). */
    asked: Span | null = null;
    /** Where the pointer is while it's over the editor. */
    at: { x: number; y: number } | null = null;
    timer = 0;
    /** Counts the questions: an answer to an older one is dropped. */
    seq = 0;
    gone = false;

    constructor(readonly view: EditorView) {
      view.dom.addEventListener("mousemove", this.move);
      view.dom.addEventListener("mouseleave", this.leave);
      view.scrollDOM.addEventListener("scroll", this.clear);
      addEventListener("keydown", this.keydown, true);
      addEventListener("keyup", this.keyup, true);
      addEventListener("blur", this.clear);
    }
    destroy() {
      this.gone = true;
      clearTimeout(this.timer);
      this.view.dom.removeEventListener("mousemove", this.move);
      this.view.dom.removeEventListener("mouseleave", this.leave);
      this.view.scrollDOM.removeEventListener("scroll", this.clear);
      removeEventListener("keydown", this.keydown, true);
      removeEventListener("keyup", this.keyup, true);
      removeEventListener("blur", this.clear);
    }
    update(u: ViewUpdate) {
      // (A change to the text: what was asked is about the old text.)
      if (u.docChanged) {
        this.forget();
        this.deco = Decoration.none;
        this.shown = null;
      }
      for (const tr of u.transactions)
        for (const e of tr.effects)
          if (e.is(setLink)) {
            const s = e.value && e.value.to <= u.state.doc.length ? e.value : null;
            this.shown = s;
            this.deco = s ? Decoration.set(linkMark(s).range(s.from, s.to)) : Decoration.none;
          }
    }

    move = (e: MouseEvent) => {
      this.at = { x: e.clientX, y: e.clientY };
      if (held(e) && !e.buttons) this.look();
      else this.clear();
    };
    leave = () => {
      this.at = null;
      this.clear();
    };
    keydown = (e: KeyboardEvent) => {
      if ((e.key === "Control" || e.key === "Meta") && this.at && held(e)) this.look();
      else if (this.asked && !held(e)) this.clear();
    };
    keyup = (e: KeyboardEvent) => {
      if (!held(e)) this.clear();
    };
    forget() {
      clearTimeout(this.timer);
      this.seq++;
      this.asked = null;
    }
    clear = () => {
      this.forget();
      if (this.shown && !this.gone) this.view.dispatch({ effects: setLink.of(null) });
    };

    /** The name under the pointer: asked about once the pointer has rested on it. */
    look() {
      const name = this.at && serverOf(this.view) ? nameAt(this.view, this.at) : null;
      if (!name) return this.clear();
      const { pos, word } = name;
      if (this.asked && this.asked.from === word.from && this.asked.to === word.to) return;
      this.clear();
      this.asked = word;
      const seq = this.seq;
      this.timer = window.setTimeout(() => void this.ask(pos, word, seq), REST_MS);
    }
    async ask(pos: number, word: Span, seq: number) {
      const p = serverOf(this.view);
      if (!p || p.client.serverCapabilities?.definitionProvider === false) return;
      type Found = lsp.Location | lsp.Location[] | lsp.LocationLink[] | null;
      let found: Found = null;
      try {
        p.client.sync();
        found = await p.client.request<lsp.DefinitionParams, Found>("textDocument/definition", {
          textDocument: { uri: p.uri },
          position: p.toPosition(pos),
        });
      } catch {
        /* no answer: nothing to go to */
      }
      if (this.gone || seq !== this.seq) return;
      const list = !found ? [] : Array.isArray(found) ? found : [found];
      if (!list.length) return;
      const atDef = judge.atDefinition(locsOf(found), p.uri, p.toPosition(pos)),
        name = this.view.state.sliceDoc(word.from, word.to),
        quoted = spotAt(this.view.state, word.from).kind === "string";
      // The stretch the server says the link is (when it tells), else the name.
      const origin = (list[0] as lsp.LocationLink).originSelectionRange;
      let span = word;
      if (origin) {
        const from = p.fromPosition(origin.start),
          to = p.fromPosition(origin.end);
        if (from <= pos && pos <= to && from < to) span = { from, to };
      }
      this.view.dispatch({ effects: setLink.of({ ...span, atDef, name, quoted }) });
    }
  },
  { decorations: (v) => v.deco },
);

export const links: Extension = [
  hover,
  // Ctrl+click on a name goes to where it's defined (on the definition: shows where it's used). Anywhere else it's a
  // plain click, as the underline (there's none there) says.
  EditorView.domEventHandlers({
    mousedown(e, view) {
      if (e.button !== 0 || !held(e) || !serverOf(view)) return false;
      const name = nameAt(view, { x: e.clientX, y: e.clientY });
      if (!name) return false;
      view.plugin(hover)?.clear();
      view.focus();
      view.dispatch({ selection: { anchor: name.pos }, userEvent: "select.pointer" });
      run("editor.definition", view);
      return true;
    },
  }),
];
