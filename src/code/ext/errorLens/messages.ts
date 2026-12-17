// The messages, drawn after the lines' ends on a layer of their own over the text (so the cursor, the selection and
// copying work as they did), each ending where the pane does.
import i18n from "i18next";
import { BlockType, EditorView, layer, type LayerMarker, type ViewUpdate } from "@codemirror/view";
import { lensField, lensOn, type Row } from "./rows";

/** How wide (in the message's letters) a message is kept when its line ends beyond the pane; the stylesheet has the
 *  same number. */
const FAR = 30;
/** One message. It ends where the pane does: the pane's right edge is kept in --cs-lens-w on the layer (below), so
 *  scrolling sideways needs nothing drawn again. */
class Message implements LayerMarker {
  /** `far`: its line ends beyond the pane, so it's kept a width of its own to be read at once scrolled there. */
  constructor(
    readonly row: Row,
    readonly left: number,
    readonly top: number,
    readonly height: number,
    readonly far: boolean,
  ) {}
  eq(o: Message) {
    return (
      this.far === o.far &&
      this.left === o.left &&
      this.top === o.top &&
      this.height === o.height &&
      this.row.from === o.row.from &&
      this.row.sev === o.row.sev &&
      this.row.text === o.row.text &&
      this.row.more === o.row.more
    );
  }
  draw() {
    const el = document.createElement("div");
    el.append(document.createElement("span"), document.createElement("span"));
    this.fill(el);
    return el;
  }
  update(el: HTMLElement) {
    this.fill(el);
    return true;
  }
  private fill(el: HTMLElement) {
    const { row } = this,
      [text, more] = el.children as unknown as HTMLElement[];
    el.className = `cs-lens-msg cs-lens-${row.sev}${this.far ? " cs-lens-far" : ""}`;
    el.dataset.from = String(row.from);
    el.title = row.more
      ? i18n.t("codeTools:errorLens.showAllTip", { count: row.more })
      : i18n.t("codeTools:errorLens.showTip");
    el.style.cssText = `left:${this.left}px;top:${this.top}px;height:${this.height}px;line-height:${this.height}px;--lens-left:${this.left}px`;
    text.className = "cs-lens-text";
    text.textContent = row.text;
    more.className = "cs-lens-more";
    more.textContent = row.more ? i18n.t("codeTools:errorLens.more", { count: row.more }) : "";
  }
}
/** Where a line is on screen, asked of the line as it's drawn: `right` is where its text ends, after whatever another
 *  part has put behind its last letter too (a suggestion shown in grey), which the place of the last letter alone
 *  doesn't tell; `top` and `height` are the line's own, which the editor's reckoning of heights can miss by a little
 *  under something drawn between the lines. Null: the line isn't drawn. */
const range = document.createRange();
function drawn(view: EditorView, pos: number): { right: number; top: number; height: number } | null {
  const c = view.coordsAtPos(pos, 1);
  if (!c) return null;
  for (let n: Node | null = view.domAtPos(pos).node; n && n !== view.contentDOM; n = n.parentNode) {
    if (!(n instanceof HTMLElement) || !n.classList.contains("cm-line")) continue;
    range.selectNodeContents(n);
    const text = range.getBoundingClientRect(),
      line = n.getBoundingClientRect();
    return { right: text.width ? Math.max(c.right, text.right) : c.right, top: line.top, height: line.height };
  }
  return { right: c.right, top: c.top, height: c.bottom - c.top };
}
/** How wide the text's part must be for the messages of lines that end beyond the pane (0: no such line), so the
 *  lines' tints and the cursor line's shade reach as far as one can scroll. Kept in --cs-lens-min on the scroller. */
const minWidth = new WeakMap<EditorView, number>();
function widen(view: EditorView, need: number) {
  if ((minWidth.get(view) || 0) === need) return;
  minWidth.set(view, need);
  view.requestMeasure({
    key: "cs-lens-min",
    read: () => null,
    write: () => {
      if (need) view.scrollDOM.style.setProperty("--cs-lens-min", `${need}px`);
      else view.scrollDOM.style.removeProperty("--cs-lens-min");
    },
  });
}
export const messages = layer({
  above: true,
  class: "cs-lens-layer",
  // (Anything that may move a line's end: the text, what's shown, the size, another part's marks in the line.)
  update: (u: ViewUpdate) =>
    u.docChanged ||
    u.viewportChanged ||
    u.geometryChanged ||
    u.startState.field(lensField) !== u.state.field(lensField) ||
    u.transactions.some((t) => t.effects.length > 0),
  markers(view) {
    const { rows } = view.state.field(lensField);
    if (!lensOn() || !rows.length) {
      widen(view, 0);
      return [];
    }
    const { from, to } = view.viewport,
      out: Message[] = [];
    const char = view.defaultCharacterWidth,
      textLeft = view.contentDOM.offsetLeft;
    let need = 0;
    const box = view.scrollDOM.getBoundingClientRect();
    const baseLeft = box.left - view.scrollDOM.scrollLeft * view.scaleX,
      baseTop = box.top - view.scrollDOM.scrollTop * view.scaleY;
    const gap = Math.round(char * 3);
    const wide = view.scrollDOM.clientWidth;
    // (The rows are in the order of the text: the first that reaches into what's drawn is found by halving.)
    let lo = 0,
      hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].end < from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < rows.length && rows[i].from <= to; i++) {
      const row = rows[i];
      let block = view.lineBlockAt(row.end);
      // (A line with something of another part's above or below it, as what the changes view shows as taken out: the
      // line itself is one of the pieces.)
      if (Array.isArray(block.type))
        block = block.type.find((b) => b.type === BlockType.Text && b.from <= row.end && b.to >= row.end) || block;
      // (A line that isn't drawn as text: inside a stretch the changes view has collapsed.)
      if (block.type !== BlockType.Text) continue;
      const at = drawn(view, row.end);
      if (!at) continue;
      const left = Math.round((at.right - baseLeft) / view.scaleX) + gap,
        far = left > wide - gap;
      out.push(
        new Message(row, left, Math.round((at.top - baseTop) / view.scaleY), Math.round(at.height / view.scaleY), far),
      );
      if (far)
        need = Math.max(
          need,
          left - textLeft + Math.ceil((Math.min(FAR, row.text.length + (row.more ? 10 : 0)) + 2) * char),
        );
    }
    widen(view, need);
    return out;
  },
});
