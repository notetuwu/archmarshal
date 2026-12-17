// What changed since the last commit, in the editor's state (cm-changes.ts shows it): the changes against git's last
// commit as the text is edited, and the one that's opened under its line.
import { StateEffect, StateField, type EditorState, type Text } from "@codemirror/state";
import { Chunk } from "@codemirror/merge";

const CONF = { scanLimit: 800, timeout: 150 };
/** The file as the last commit has it (null: no marks). */
export const setHead = StateEffect.define<Text | null>();
/** The change that is opened under its line: a place in it (null: none). */
export const setPeek = StateEffect.define<number | null>();
export interface Changes {
  orig: Text | null;
  chunks: readonly Chunk[];
}
export const changes = StateField.define<Changes>({
  create: () => ({ orig: null, chunks: [] }),
  update(v, tr) {
    for (const e of tr.effects)
      if (e.is(setHead)) return { orig: e.value, chunks: e.value ? Chunk.build(e.value, tr.state.doc, CONF) : [] };
    return tr.docChanged && v.orig
      ? { orig: v.orig, chunks: Chunk.updateB(v.chunks, v.orig, tr.state.doc, tr.changes, CONF) }
      : v;
  },
});
export type Kind = "add" | "mod" | "del";
export const kindOf = (c: Chunk): Kind => (c.fromB >= c.toB ? "del" : c.fromA >= c.toA ? "add" : "mod");
/** The lines a change is on (a change that only took lines out sits on the line after them). */
export const linesOf = (c: Chunk, doc: Text): [number, number] => {
  const from = doc.lineAt(Math.min(c.fromB, doc.length)).number;
  return [from, c.fromB >= c.toB ? from : doc.lineAt(Math.min(c.endB, doc.length)).number];
};
export const chunkAt = (state: EditorState, pos: number) => {
  const { chunks } = state.field(changes),
    line = state.doc.lineAt(Math.min(pos, state.doc.length)).number;
  return chunks.find((c) => {
    const [a, b] = linesOf(c, state.doc);
    return line >= a && line <= b;
  });
};
export const peek = StateField.define<number | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) {
      if (e.is(setPeek)) return e.value;
      if (e.is(setHead)) return null;
    }
    return v != null && tr.docChanged ? tr.changes.mapPos(v) : v;
  },
});
