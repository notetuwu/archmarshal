// Code in a hover or the parameters' box, coloured as the editor colours it: a block of code, and a declaration as a
// server writes it (read the way that fits it best). Also what the Markdown is shown with (MdHost).
import { language, highlightingFor, LanguageDescription, type Language } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightCode } from "@lezer/highlight";
import type { EditorState } from "@codemirror/state";
import { el } from "./dom";

/** What the text is shown with: the editor's state (for the colours), and what a link to a file does. */
export interface MdHost {
  state: EditorState;
  /** A link to a place in a file ("file:///c:/x/lib.ts#42,17"): opens it. */
  openFile(uri: string): void;
}

/** TypeScript and JavaScript are one family: a ```ts block in a .tsx file is coloured by that file's language. */
const TS = new Set([
  "ts",
  "typescript",
  "tsx",
  "typescriptreact",
  "js",
  "javascript",
  "jsx",
  "javascriptreact",
  "mts",
  "cts",
  "mjs",
  "cjs",
]);
export const isTs = (lang: Language | null) => !!lang && TS.has(lang.name);
/** The language a block names; without a name (or with the file's own), the file's. One that isn't loaded yet is
 *  fetched for the next time, and the block is plain this once. */
function langOf(state: EditorState, name: string): Language | null {
  const own = state.facet(language),
    n = name.toLowerCase();
  if (!n) return own;
  if (own && (own.name === n || (TS.has(n) && TS.has(own.name)))) return own;
  const desc = LanguageDescription.matchLanguageName(languages, n, true);
  if (!desc) return null;
  if (desc.support) return desc.support.language;
  void desc.load().catch(() => {});
  return null;
}
/** Writes code into an element in the editor's colours. `skip`: that many characters at the start were put before
 *  the code only so that it reads as a whole statement, and aren't shown. `mark`: a stretch of what's shown that
 *  gets a class of its own (the parameter being typed). `take`: how much is shown after the skipped start. */
export interface Mark {
  from: number;
  to: number;
  cls: string;
}
export function paint(
  into: HTMLElement,
  state: EditorState,
  code: string,
  lang: Language | null,
  skip = 0,
  mark?: Mark,
  take = Infinity,
) {
  let pos = -skip,
    marked: HTMLElement | null = null;
  const put = (text: string, cls: string) => {
    // (Cut where the hidden start ends and where the marked stretch begins and ends.)
    while (text && pos < take) {
      if (pos + text.length > take && pos >= 0) text = text.slice(0, take - pos);
      if (pos < 0) {
        const n = Math.min(text.length, -pos);
        pos += n;
        text = text.slice(n);
        continue;
      }
      const inMark = !!mark && pos >= mark.from && pos < mark.to;
      const edge = !mark ? Infinity : pos < mark.from ? mark.from : pos < mark.to ? mark.to : Infinity;
      const piece = text.slice(0, Math.max(1, Math.min(text.length, edge - pos)));
      if (inMark && !marked) marked = into.appendChild(el("span", mark!.cls));
      const parent = inMark ? marked! : into;
      if (cls) parent.appendChild(el("span", cls, piece));
      else parent.appendChild(document.createTextNode(piece));
      pos += piece.length;
      text = text.slice(piece.length);
    }
  };
  let tree = null;
  try {
    tree = lang && lang.parser.parse(code);
  } catch {
    /* shown plain */
  }
  if (!tree) {
    put(code, "");
    return;
  }
  highlightCode(code, tree, { style: (tags) => highlightingFor(state, tags) }, put, () => put("\n", ""));
}
/** How many places of a piece of code the language couldn't read (fewer: a better way of reading it). */
export function errorsIn(lang: Language, code: string) {
  let n = 0;
  lang.parser.parse(code).iterate({
    enter: (node) => {
      if (node.type.isError) n++;
    },
  });
  return n;
}

/** A declaration as a server writes it in a hover or for a call ("send(parcel: Parcel): number", "weight: number"):
 *  not a whole statement, so TypeScript's is read in the way that fits it best (as a function, a constant, a type,
 *  a class's member) and coloured by that. */
const WAYS: [string, string][] = [
  ["", ""],
  ["declare function ", ""],
  ["declare const ", ""],
  ["let x: ", ""],
  ["class X { ", " }"],
];
export function paintDecl(into: HTMLElement, state: EditorState, code: string, lang: Language | null, mark?: Mark) {
  if (!lang || !isTs(lang) || code.length > 4000) return paint(into, state, code, lang, 0, mark);
  let best = WAYS[0],
    least = Infinity;
  try {
    for (const w of WAYS) {
      const n = errorsIn(lang, w[0] + code + w[1]);
      if (n < least) {
        least = n;
        best = w;
      }
    }
  } catch {
    /* as it is */
  }
  paint(into, state, best[0] + code + best[1], lang, best[0].length, mark, code.length);
}

/** A block of code. */
export function codeBlock(host: MdHost, code: string, lang = ""): HTMLElement {
  const pre = el("pre", "cs-md-code"),
    c = pre.appendChild(el("code"));
  paint(c, host.state, code.replace(/\n+$/, ""), langOf(host.state, lang));
  return pre;
}
