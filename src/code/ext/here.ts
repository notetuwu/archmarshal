// What there is at a place in the code, for the commands that go from a name to other places (../lsp.ts), the
// right-click menu (contextMenu.tsx) and the Ctrl underline (links.ts): first what the grammar says (a name, a comment,
// a string, a word of the language, or nothing), then the language server's answers, compared with the place itself.
// The server answers about a name's own definition with that same place ("the definition of x is here"), and about a
// plain function's implementations with the function: these helpers tell such answers from ones that lead elsewhere.
import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { LSPClient } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";

/** What the cursor is on. `defining`: the grammar calls it a name being defined (a guess, before the server says). */
export interface Spot {
  kind: "name" | "comment" | "string" | "keyword" | "blank";
  word: { from: number; to: number } | null;
  text: string;
  defining: boolean;
}
export function spotAt(state: EditorState, pos: number): Spot {
  const w = state.wordAt(pos);
  if (!w) return { kind: "blank", word: null, text: "", defining: false };
  const text = state.sliceDoc(w.from, w.to);
  const node = syntaxTree(state).resolveInner(w.from, 1);
  const kindOf = (name: string): Spot["kind"] | null =>
    /comment/i.test(name)
      ? "comment"
      : // (Stream grammars name their tokens by style; Lezer's name a keyword by its own text.)
        /string/i.test(name)
        ? "string"
        : name === text || /keyword|literal|^number$|^atom$|^bool|^null$|^this$|^super$/i.test(name)
          ? "keyword"
          : null;
  let kind = kindOf(node.name);
  // (A word inside a comment or a string that the grammar parses further; a name in a template string's ${…} stays
  // a name.)
  if (!kind && node.parent && !/interpolation/i.test(node.parent.name)) {
    const k = kindOf(node.parent.name);
    if (k === "comment" || k === "string") kind = k;
  }
  return {
    kind: kind ?? "name",
    word: { from: w.from, to: w.to },
    text,
    defining: !kind && /Definition$/.test(node.name),
  };
}

/** The server's answer as a list of places (it may send one place, several, or links). */
export function locsOf(r: lsp.Location | lsp.Location[] | lsp.LocationLink[] | null | undefined): lsp.Location[] {
  return !r
    ? []
    : (Array.isArray(r) ? r : [r]).map((l) =>
        "targetUri" in l ? { uri: l.targetUri, range: l.targetSelectionRange || l.targetRange } : l,
      );
}
/** One spelling of a file's URI (servers write the drive letter and the colon in different ways). */
const fileKey = (uri: string) => {
  try {
    return decodeURIComponent(uri).replace(/\\/g, "/").toLowerCase();
  } catch {
    return uri.toLowerCase();
  }
};
export const sameFile = (a: string, b: string) => fileKey(a) === fileKey(b);
const before = (a: lsp.Position, b: lsp.Position) =>
  a.line < b.line || (a.line === b.line && a.character <= b.character);
/** Whether a place is the one at `pos` in file `uri` (the place's stretch holds it, ends included). */
export const covers = (loc: lsp.Location, uri: string, pos: lsp.Position) =>
  sameFile(loc.uri, uri) && before(loc.range.start, pos) && before(pos, loc.range.end);
export const samePlace = (a: lsp.Location, b: lsp.Location) =>
  sameFile(a.uri, b.uri) &&
  a.range.start.line === b.range.start.line &&
  a.range.start.character === b.range.start.character;

/** The answers that say where a name leads, judged from the place they were asked about. */
export const judge = {
  /** The name's definition is the place itself. */
  atDefinition: (def: lsp.Location[], uri: string, pos: lsp.Position) => def.length === 1 && covers(def[0], uri, pos),
  /** Implementations other than the place itself (a class's own name, a function's) and its definition (what a
   *  plain function's or a variable's "implementation" is). */
  otherImplementations: (impl: lsp.Location[], def: lsp.Location[] | undefined, uri: string, pos: lsp.Position) =>
    impl.filter((l) => !covers(l, uri, pos) && !def?.some((d) => samePlace(d, l))),
  /** A type definition that's somewhere else than the place and the name's own definition. */
  otherTypes: (type: lsp.Location[], def: lsp.Location[] | undefined, uri: string, pos: lsp.Position) =>
    type.filter((l) => !covers(l, uri, pos) && !def?.some((d) => samePlace(d, l))),
};

/** Asks the server, giving up waiting after `ms` (undefined then, or when it failed; `fail` hears why it failed). */
export function ask<T>(
  client: LSPClient,
  method: string,
  params: unknown,
  ms = 4000,
  fail?: (message: string) => void,
): Promise<T | undefined> {
  return new Promise((done) => {
    const t = setTimeout(() => done(undefined), ms);
    client.request<unknown, T>(method, params).then(
      (r) => {
        clearTimeout(t);
        done(r);
      },
      (e) => {
        clearTimeout(t);
        fail?.((e as Error)?.message || String(e));
        done(undefined);
      },
    );
  });
}
