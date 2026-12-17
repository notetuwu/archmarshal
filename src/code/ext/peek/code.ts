// The code at the left of the peek: an editor of its own that can't be changed, in the file's language and the
// code theme, with the places marked and the chosen one's line in the middle.
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, lineNumbers, type DecorationSet } from "@codemirror/view";
import { LanguageDescription, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";
import { codeTheme } from "../codeTheme";
import { fileOf } from "../shared";
import type { Group, PeekPos } from "./types";

const langs = new Map<string, Promise<LanguageSupport | null>>();
export function langFor(path: string) {
  const desc = LanguageDescription.matchFilename(languages, path.split("/").pop() || path);
  if (!desc) return Promise.resolve(null);
  let p = langs.get(desc.name);
  if (!p) {
    p = desc.load().catch(() => null);
    langs.set(desc.name, p);
  }
  return p;
}
export const setMarks = StateEffect.define<DecorationSet>();
const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (set, tr) => {
    for (const e of tr.effects) if (e.is(setMarks)) set = e.value;
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});
export const HIT = Decoration.mark({ class: "cs-pk-hit" }),
  HIT_ON = Decoration.mark({ class: "cs-pk-hit on" }),
  LINE_ON = Decoration.line({ class: "cs-pk-at" });
export function offset(doc: EditorState["doc"], p: PeekPos) {
  if (p.line >= doc.lines) return doc.length;
  const l = doc.line(p.line + 1);
  return Math.min(l.to, l.from + p.character);
}
export function codeState(g: Group) {
  return EditorState.create({
    doc: g.text ?? "",
    extensions: [
      lineNumbers(),
      syntaxHighlighting(classHighlighter),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      fileOf.of(g.path),
      marksField,
      codeTheme,
    ],
  });
}
/** The chosen place's line in the middle of the code (the code's own scroll only: the editor around it stays put). */
export function centre(pv: EditorView, pos: number) {
  pv.requestMeasure({
    read: (v) => {
      const b = v.lineBlockAt(pos);
      return Math.max(0, b.top + b.height / 2 - v.scrollDOM.clientHeight / 2);
    },
    write: (top, v) => {
      v.scrollDOM.scrollTop = top;
    },
  });
}
