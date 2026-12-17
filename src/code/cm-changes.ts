// The marks of what changed since the last commit, in the editor (part of the editor's own piece of the page, cm.ts):
// a thin bar beside the numbers of every line that differs from git's last commit (new lines green, changed ones blue,
// a small red corner where lines were taken out), the same as ticks along the scrollbar (ext/scrollbar.ts draws them),
// and, on a click on a mark, that one change shown right under the line: what was there and what is there now, with
// buttons to go to the change before or after, to revert the change (one step to undo), to stage only this change
// (server/code/gitdo.ts: stagechange), and to close (Esc closes too).
import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Text,
} from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, WidgetType, gutter, keymap } from "@codemirror/view";
import { Chunk } from "@codemirror/merge";
import i18n from "i18next";
import { fileOf, hostOf } from "./ext/shared";
import { gitDo } from "./git-types";

const CONF = { scanLimit: 800, timeout: 150 };
/** The file as the last commit has it (null: no marks). */
export const setHead = StateEffect.define<Text | null>();
/** The change that is opened under its line: a place in it (null: none). */
const setPeek = StateEffect.define<number | null>();
interface Changes {
  orig: Text | null;
  chunks: readonly Chunk[];
}
const changes = StateField.define<Changes>({
  create: () => ({ orig: null, chunks: [] }),
  update(v, tr) {
    for (const e of tr.effects)
      if (e.is(setHead)) return { orig: e.value, chunks: e.value ? Chunk.build(e.value, tr.state.doc, CONF) : [] };
    return tr.docChanged && v.orig
      ? { orig: v.orig, chunks: Chunk.updateB(v.chunks, v.orig, tr.state.doc, tr.changes, CONF) }
      : v;
  },
});
type Kind = "add" | "mod" | "del";
const kindOf = (c: Chunk): Kind => (c.fromB >= c.toB ? "del" : c.fromA >= c.toA ? "add" : "mod");
/** The lines a change is on (a change that only took lines out sits on the line after them). */
const linesOf = (c: Chunk, doc: Text): [number, number] => {
  const from = doc.lineAt(Math.min(c.fromB, doc.length)).number;
  return [from, c.fromB >= c.toB ? from : doc.lineAt(Math.min(c.endB, doc.length)).number];
};
const chunkAt = (state: EditorState, pos: number) => {
  const { chunks } = state.field(changes),
    line = state.doc.lineAt(Math.min(pos, state.doc.length)).number;
  return chunks.find((c) => {
    const [a, b] = linesOf(c, state.doc);
    return line >= a && line <= b;
  });
};

class Bar extends GutterMarker {
  constructor(readonly kind: Kind) {
    super();
    this.elementClass = `cs-chg-${kind}`;
  }
  elementClass: string;
  eq(other: Bar) {
    return other.kind === this.kind;
  }
}
const BARS = { add: new Bar("add"), mod: new Bar("mod"), del: new Bar("del") };
const cache = new WeakMap<Changes, ReturnType<RangeSetBuilder<GutterMarker>["finish"]>>();
const bars = gutter({
  class: "cs-chg",
  markers(view) {
    const v = view.state.field(changes);
    let set = cache.get(v);
    if (!set) {
      const b = new RangeSetBuilder<GutterMarker>(),
        doc = view.state.doc;
      let last = 0;
      for (const c of v.chunks) {
        const [from, to] = linesOf(c, doc),
          kind = kindOf(c);
        for (let n = Math.max(from, last + 1); n <= to; n++) {
          b.add(doc.line(n).from, doc.line(n).from, BARS[kind]);
          last = n;
        }
      }
      cache.set(v, (set = b.finish()));
    }
    return set;
  },
  domEventHandlers: {
    mousedown(view, line) {
      const c = chunkAt(view.state, line.from);
      if (!c) return false;
      const open = view.state.field(peek),
        mine = open != null && chunkAt(view.state, open) === c;
      view.dispatch({ effects: setPeek.of(mine ? null : Math.min(c.fromB, view.state.doc.length)) });
      return true;
    },
  },
});

/** The same marks along the scrollbar (ext/scrollbar.ts draws them): each change's first and last line (where each
 *  starts) and its kind, kept while the changes are the same. */
const NO_TICKS: readonly { from: number; to: number; kind: Kind }[] = [];
const ticksOf = new WeakMap<Changes, { from: number; to: number; kind: Kind }[]>();
export function changeTicks(state: EditorState): readonly { from: number; to: number; kind: Kind }[] {
  const v = state.field(changes, false);
  if (!v || !v.chunks.length) return NO_TICKS;
  let out = ticksOf.get(v);
  if (!out) {
    const doc = state.doc;
    out = v.chunks.slice(0, 2000).map((c) => {
      const [from, to] = linesOf(c, doc);
      return { from: doc.line(from).from, to: doc.line(to).from, kind: kindOf(c) };
    });
    ticksOf.set(v, out);
  }
  return out;
}

const ICONS = {
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
const button = (icon: keyof typeof ICONS, title: string, run: () => void, off = false) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "icon-btn";
  b.title = title;
  b.disabled = off;
  b.innerHTML = `<svg class="lucide" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</svg>`;
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = (e) => {
    e.preventDefault();
    run();
  };
  return b;
};
/** One change, opened under its line: the lines that were there, and the lines that are there now. */
class Peek extends WidgetType {
  constructor(
    readonly at: number,
    readonly n: number,
    readonly of: number,
    readonly was: string[],
    readonly is: string[],
    readonly canRevert: boolean,
    readonly canStage: boolean,
  ) {
    super();
  }
  eq(o: Peek) {
    return (
      o.n === this.n &&
      o.of === this.of &&
      o.canRevert === this.canRevert &&
      o.canStage === this.canStage &&
      o.was.join("\n") === this.was.join("\n") &&
      o.is.join("\n") === this.is.join("\n")
    );
  }
  toDOM(view: EditorView) {
    const box = document.createElement("div"),
      head = box.appendChild(document.createElement("div")),
      body = box.appendChild(document.createElement("div"));
    box.className = "cs-peek";
    head.className = "cs-peek-head";
    body.className = "cs-peek-body";
    const label = head.appendChild(document.createElement("span"));
    label.textContent = i18n.t("code:cmChanges.label", { n: this.n, count: this.of });
    const go = (step: number) => {
      const { chunks } = view.state.field(changes),
        c = chunks[(this.n - 1 + step + chunks.length) % chunks.length];
      if (!c) return;
      const pos = Math.min(c.fromB, view.state.doc.length);
      view.dispatch({ effects: [setPeek.of(pos), EditorView.scrollIntoView(pos, { y: "center" })] });
    };
    head.append(
      button("up", i18n.t("code:cmChanges.previous"), () => go(-1), this.of < 2),
      button("down", i18n.t("code:cmChanges.next"), () => go(1), this.of < 2),
      button("undo", i18n.t("code:cmChanges.revert"), () => revert(view, this.at), !this.canRevert),
      button(
        "plus",
        this.canStage ? i18n.t("code:cmChanges.stage") : i18n.t("code:cmChanges.cantStage"),
        () => void stage(view, this.at),
        !this.canStage,
      ),
      button("x", i18n.t("common:actions.closeEscTip"), () => view.dispatch({ effects: setPeek.of(null) })),
    );
    const row = (cls: string, sign: string, text: string) => {
      const d = body.appendChild(document.createElement("div"));
      d.className = cls;
      d.dataset.sign = sign;
      d.textContent = text || " ";
    };
    for (const l of this.was) row("cs-peek-del", "−", l);
    for (const l of this.is) row("cs-peek-add", "+", l);
    return box;
  }
  ignoreEvent() {
    return true;
  }
}
/** Puts the lines of the last commit back in place of one change. */
function revert(view: EditorView, pos: number) {
  const { state } = view,
    { orig } = state.field(changes),
    c = chunkAt(state, pos);
  if (!c || !orig) return;
  let insert = orig.sliceString(c.fromA, Math.max(c.fromA, c.toA - 1));
  if (c.fromA !== c.toA && c.toB <= state.doc.length) insert += state.lineBreak;
  view.dispatch({
    changes: { from: c.fromB, to: Math.min(state.doc.length, c.toB), insert },
    effects: setPeek.of(null),
    userEvent: "revert",
  });
}
/** Stages only this change: the last commit's text with it made is what goes into the next commit for this file (what
 *  else of the file is staged already stays). Says what happened in a toast. */
async function stage(view: EditorView, pos: number) {
  const { state } = view,
    { orig } = state.field(changes),
    c = chunkAt(state, pos);
  const host = state.facet(hostOf),
    at = host?.locate(state.facet(fileOf));
  if (!c || !orig || !host || !at) return;
  let insert = state.doc.sliceString(c.fromB, Math.max(c.fromB, c.toB - 1));
  if (c.fromB !== c.toB && c.toA <= orig.length) insert += "\n";
  const text = orig.sliceString(0, c.fromA) + insert + orig.sliceString(Math.min(c.toA, orig.length));
  try {
    const r = await gitDo(at.root, "stagechange", { path: at.rel, head: orig.toString(), text });
    host.say(r.said || i18n.t("code:cmChanges.staged"), true);
    if (view.state.field(peek) != null) view.dispatch({ effects: setPeek.of(null) });
  } catch (e) {
    host.say((e as Error).message);
  }
}
const peek = StateField.define<number | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) {
      if (e.is(setPeek)) return e.value;
      if (e.is(setHead)) return null;
    }
    return v != null && tr.docChanged ? tr.changes.mapPos(v) : v;
  },
});
const peekShown = EditorView.decorations.compute([peek, changes], (state) => {
  const at = state.field(peek),
    { chunks, orig } = state.field(changes);
  if (at == null || !orig) return Decoration.none;
  const c = chunkAt(state, at);
  if (!c) return Decoration.none;
  const doc = state.doc,
    lines = (t: Text, from: number, to: number, end: number) =>
      to > from ? t.sliceString(from, Math.min(t.length, end)).split("\n") : [];
  const widget = new Peek(
    at,
    chunks.indexOf(c) + 1,
    chunks.length,
    lines(orig, c.fromA, c.toA, c.endA).slice(0, 200),
    lines(doc, c.fromB, c.toB, c.endB).slice(0, 200),
    !state.readOnly,
    orig.length > 0 && !state.readOnly && !!state.facet(hostOf)?.locate(state.facet(fileOf)),
  );
  const [, last] = linesOf(c, doc),
    gone = c.fromB >= c.toB,
    past = c.fromB > doc.length;
  // Under the change's last line; a change that only took lines out: where they were (above the line after them).
  return Decoration.set(
    gone && !past
      ? Decoration.widget({ widget, block: true, side: -1 }).range(doc.line(last).from)
      : Decoration.widget({ widget, block: true, side: 1 }).range(doc.line(last).to),
  );
});
const closeKey = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      if (view.state.field(peek) == null) return false;
      view.dispatch({ effects: setPeek.of(null) });
      return true;
    },
  },
]);

export const changeMarks: Extension = [changes, peek, bars, peekShown, closeKey];
