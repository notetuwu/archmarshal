// What the completion list knows about an entry beyond what CodeMirror shows (its kind, signature, tag, the letters
// that matched), the entries before they're filtered, and the small pieces the docs panel is made of.
import type { Completion } from "@codemirror/autocomplete";

// ---- What the list knows about an entry beyond what CodeMirror shows ----
export interface Meta {
  kind: string;
  /** Written right after the name, quieter (a function's parameters). */
  sig?: string;
  /** A small label at the end ("snippet"). */
  tag?: string;
  /** Not to be used anymore: struck through. */
  old?: boolean;
}
export const metas = new WeakMap<Completion, Meta>();
/** Where in an entry's name what was typed was found (pairs of from and to). */
export const marks = new WeakMap<Completion, readonly number[]>();

export interface Entry {
  c: Completion;
  /** What the typed text is held against, and the same in small letters. */
  filter: string;
  lower: string;
  /** Its place among others that match as well: the server's own order. */
  sort: string;
  /** From the server, a snippet, or a word of the file. */
  group: 0 | 1 | 2;
  /** Whose snippet it is: 0 the person's own (or the folder's), 1 a pack's. They come before everything else. */
  whose?: 0 | 1;
  /** How far before the list's start this entry's own text starts (a server may replace more than the word). */
  back: number;
  /** A snippet for a statement ("function", "for", "def"): first among those that fit as well, its keyword under it. */
  keyword?: boolean;
}
/** What was asked for once and is filtered again as more is typed. */
export interface Base {
  entries: Entry[];
  /** Nothing before here may change while the list is up. */ safe: number;
  /** The server has more than it sent. */ partial: boolean;
}

// ---- The docs panel ----
export function docBox(...parts: (Node | null)[]) {
  const box = document.createElement("div");
  box.className = "cmp-doc";
  for (const p of parts) if (p) box.append(p);
  return box.childNodes.length ? box : null;
}
export function el(tag: string, cls: string, text?: string) {
  const n = document.createElement(tag);
  n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
