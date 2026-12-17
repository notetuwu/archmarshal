// One change since the last commit, opened under its line (a click on its mark, cm-changes.ts): what was there and
// what is there now, with buttons to go to the change before or after, revert it, stage only it, and close.
import { EditorView, Decoration, WidgetType } from "@codemirror/view";
import type { Text } from "@codemirror/state";
import i18n from "i18next";
import { fileOf, hostOf } from "./ext/shared";
import { gitDo } from "./git-types";
import { changes, chunkAt, linesOf, peek, setPeek } from "./cm-changes-state";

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
export const peekShown = EditorView.decorations.compute([peek, changes], (state) => {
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
