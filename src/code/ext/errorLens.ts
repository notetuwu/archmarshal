// Problems shown in the line, as Error Lens does: a line with a problem is tinted by its worst one (error, warning,
// info, hint), that one's message is written after the line's end in the same colour ("+2 more" when there are
// others), and its line number gets a dot. Clicking a message, or "Show the problems on this line", opens all of the
// line's messages in full, each a way to its place.
//
// It all comes from the problems the editor's state holds (@codemirror/lint: the language servers put them there).
// The messages aren't in the text: they are drawn on a layer of their own over it, placed from where each line ends,
// so the cursor, the selection and copying work as they did. A line folded into another shows its problems on the
// line it's folded into. Whether it's on is the person's choice, remembered in the browser; off, a class on the page
// hides it everywhere at once (the wavy underlines stay). Its look is in ../css/errorlens.css.
import i18n from "i18next";
import {
  Prec,
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  BlockType,
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  closeHoverTooltips,
  gutterLineClass,
  keymap,
  layer,
  showTooltip,
  type DecorationSet,
  type LayerMarker,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import { forEachDiagnostic, setDiagnosticsEffect, type Diagnostic } from "@codemirror/lint";
import { foldedRanges } from "@codemirror/language";
import { setEditorCommands } from "../../commands";
import { kept } from "../files";
import { hostOf } from "./shared";

type Sev = "error" | "warning" | "info" | "hint";
const RANK: Record<string, number> = { hint: 0, info: 1, warning: 2, error: 3 };
const SEVS: Sev[] = ["hint", "info", "warning", "error"];
const sevOf = (d: Diagnostic): Sev => (d.severity in RANK ? (d.severity as Sev) : "error");

// ---- On or off (the person's choice, for every editor) ----
const KEY = "cs-errorlens";
let on = kept.get<boolean>(KEY, true) !== false;
const showOn = () => document.documentElement.classList.toggle("cs-lens-off", !on);
showOn();

// ---- What each line has ----
/** A line (as it's seen: a folded stretch counts as the line it's folded into) with problems. `from`: where the line
 *  starts; `end`: where it ends on screen; `at`: where its worst problem is; `more`: how many others it has. */
interface Row {
  from: number;
  end: number;
  at: number;
  sev: Sev;
  text: string;
  more: number;
}
interface Lens {
  rows: Row[];
  tint: DecorationSet;
  marks: RangeSet<GutterMarker>;
}
const NONE: Lens = { rows: [], tint: Decoration.none, marks: RangeSet.empty };

const TINT = Object.fromEntries(
  SEVS.map((s) => [s, Decoration.line({ class: `cs-lens-line cs-lens-${s}` })]),
) as Record<Sev, Decoration>;
class Dot extends GutterMarker {
  constructor(readonly sev: Sev) {
    super();
    this.elementClass = `cs-lens-g cs-lens-${sev}`;
  }
  eq(o: Dot) {
    return o.sev === this.sev;
  }
}
const DOT = Object.fromEntries(SEVS.map((s) => [s, new Dot(s)])) as Record<Sev, Dot>;

/** The line a place is seen on: from the start of the line a fold hides it in, to the end of the last line folded
 *  into that one. */
function seenLine(state: EditorState, pos: number): { from: number; end: number } {
  const doc = state.doc,
    folds = foldedRanges(state);
  const line = doc.lineAt(Math.max(0, Math.min(pos, doc.length)));
  let from = line.from,
    end = line.to;
  if (!folds.size) return { from, end };
  for (let again = true; again;) {
    again = false;
    folds.between(from, from, (f, t) => {
      if (f < from && t >= from) {
        from = doc.lineAt(f).from;
        again = true;
        return false;
      }
    });
  }
  for (let again = true; again;) {
    again = false;
    folds.between(end, end, (f, t) => {
      if (f <= end && t > end) {
        end = doc.lineAt(t).to;
        again = true;
        return false;
      }
    });
  }
  return { from, end };
}
/** A message as one line (the rest is read by opening it). */
const oneLine = (message: string) => {
  const t = message.trim().split(/\r?\n/, 1)[0].trim();
  return t.length > 400 ? `${t.slice(0, 400)}…` : t;
};

function build(state: EditorState): Lens {
  const rows: Row[] = [];
  // (The problems come in the order of the text, so those of one line follow each other.)
  let cur: Row | null = null,
    worst = -1;
  forEachDiagnostic(state, (d, at) => {
    if (!cur || at > cur.end || at < cur.from) {
      const seen = seenLine(state, at);
      cur = rows.length && rows[rows.length - 1].from === seen.from ? rows[rows.length - 1] : null;
      if (!cur) {
        cur = { ...seen, at, sev: "hint", text: "", more: -1 };
        rows.push(cur);
        worst = -1;
      }
    }
    cur.more++;
    const rank = RANK[sevOf(d)];
    if (rank > worst) {
      worst = rank;
      cur.sev = sevOf(d);
      cur.text = oneLine(d.message);
      cur.at = at;
    }
  });
  if (!rows.length) return NONE;
  rows.sort((a, b) => a.from - b.from);
  const tint: Range<Decoration>[] = [],
    marks: Range<GutterMarker>[] = [];
  for (const r of rows) {
    tint.push(TINT[r.sev].range(r.from));
    marks.push(DOT[r.sev].range(r.from));
  }
  return { rows, tint: Decoration.set(tint), marks: RangeSet.of(marks) };
}
const lensField = StateField.define<Lens>({
  create: build,
  update(lens, tr) {
    const changed =
      tr.docChanged ||
      tr.effects.some((e) => e.is(setDiagnosticsEffect)) ||
      foldedRanges(tr.startState) !== foldedRanges(tr.state);
    return changed ? build(tr.state) : lens;
  },
  provide: (f) => [EditorView.decorations.from(f, (l) => l.tint), gutterLineClass.from(f, (l) => l.marks)],
});
/** The row a place is on (null: its line has no problem). */
function rowAt(state: EditorState, pos: number): Row | null {
  const { from } = seenLine(state, pos);
  return state.field(lensField).rows.find((r) => r.from === from) || null;
}

// ---- The messages, drawn after the lines' ends ----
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
const messages = layer({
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
    if (!on || !rows.length) {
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

// ---- All of a line's messages, opened from it ----
const showFor = StateEffect.define<number | null>();
function tipFor(state: EditorState, lineFrom: number): Tooltip | null {
  const row = state.field(lensField).rows.find((r) => r.from === lineFrom);
  if (!row) return null;
  const found: { d: Diagnostic; at: number }[] = [];
  forEachDiagnostic(state, (d, at) => {
    if (at >= row.from && at <= row.end) found.push({ d, at });
  });
  found.sort((a, b) => RANK[sevOf(b.d)] - RANK[sevOf(a.d)] || a.at - b.at);
  // (Below the place of the worst one; a place a fold hides has none, so then it's the line's start.)
  const hidden = state.doc.lineAt(row.at).from !== row.from;
  return {
    pos: hidden ? row.from : row.at,
    above: false,
    create(view) {
      const dom = document.createElement("div");
      dom.className = "cm-tooltip-lint cs-lens-tip";
      for (const { d, at } of found) {
        const item = dom.appendChild(document.createElement("div")),
          line = view.state.doc.lineAt(Math.min(at, view.state.doc.length));
        item.className = `cm-diagnostic cm-diagnostic-${sevOf(d)}`;
        item.title = i18n.t("codeTools:errorLens.goTo", { line: line.number, column: at - line.from + 1 });
        item.appendChild(document.createElement("span")).textContent = d.message;
        if (d.source) {
          const src = item.appendChild(document.createElement("div"));
          src.className = "cm-diagnosticSource";
          src.textContent = d.source;
        }
        item.onmousedown = (e) => {
          e.preventDefault();
          const pos = Math.min(at, view.state.doc.length);
          view.dispatch({
            selection: { anchor: pos },
            effects: EditorView.scrollIntoView(pos, { y: "nearest" }),
            userEvent: "select",
          });
          view.focus();
        };
      }
      return { dom };
    },
  };
}
const tipField = StateField.define<{ line: number; tip: Tooltip } | null>({
  create: () => null,
  update(open, tr) {
    for (const e of tr.effects)
      if (e.is(showFor)) {
        const tip = e.value == null ? null : tipFor(tr.state, e.value);
        return tip ? { line: e.value!, tip } : null;
      }
    // (It goes when the person does something else: types, or puts the cursor elsewhere.)
    return open && (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(setDiagnosticsEffect))) ? null : open;
  },
  provide: (f) => showTooltip.from(f, (v) => v?.tip ?? null),
});
/** Opens a line's messages (or shuts them when they're the ones open), with the cursor at its worst problem. */
function open(view: EditorView, row: Row) {
  if (view.state.field(tipField)?.line === row.from) {
    view.dispatch({ effects: showFor.of(null) });
    return;
  }
  const hidden = view.state.doc.lineAt(row.at).from !== row.from,
    pos = hidden ? row.from : row.at;
  view.dispatch({
    selection: { anchor: pos },
    effects: [showFor.of(row.from), closeHoverTooltips, EditorView.scrollIntoView(pos, { y: "nearest" })],
  });
}
const shut = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      if (!view.state.field(tipField, false)) return false;
      view.dispatch({ effects: showFor.of(null) });
      return true;
    },
  },
]);

/** Per editor: the pane's right edge for the messages to end at, and the click on one. */
const pane = ViewPlugin.fromClass(
  class {
    private last = "";
    private layer: HTMLElement | null = null;
    private measure = {
      key: "cs-lens-w",
      read: (view: EditorView) => `${view.scrollDOM.clientWidth + view.scrollDOM.scrollLeft}px`,
      // (On the layer, not the scroller: only the messages have to be laid out again while scrolling sideways.)
      write: (w: string, view: EditorView) => {
        if (!this.layer?.isConnected) {
          this.layer = view.scrollDOM.querySelector<HTMLElement>(".cs-lens-layer");
          this.last = "";
        }
        if (this.layer && w !== this.last) this.layer.style.setProperty("--cs-lens-w", (this.last = w));
      },
    };
    private scroll = () => this.view.requestMeasure(this.measure);
    private down = (e: MouseEvent) => {
      const el = e.button === 0 ? (e.target as HTMLElement).closest?.<HTMLElement>(".cs-lens-msg") : null;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      const row = this.view.state.field(lensField).rows.find((r) => r.from === Number(el.dataset.from));
      this.view.focus();
      if (row) open(this.view, row);
    };
    constructor(readonly view: EditorView) {
      view.scrollDOM.addEventListener("scroll", this.scroll, { passive: true });
      view.scrollDOM.addEventListener("mousedown", this.down);
      view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      if (u.geometryChanged) u.view.requestMeasure(this.measure);
    }
    destroy() {
      this.view.scrollDOM.removeEventListener("scroll", this.scroll);
      this.view.scrollDOM.removeEventListener("mousedown", this.down);
    }
  },
);

// ---- Its commands (../../commands.ts lists them) ----
setEditorCommands({
  "editor.errorLens": (view) => {
    on = !on;
    kept.set(KEY, on);
    showOn();
    // (Every editor on the page draws its messages again, or takes them away.)
    for (const dom of document.querySelectorAll<HTMLElement>(".cm-editor"))
      EditorView.findFromDOM(dom)?.dispatch({ effects: redraw.of(null) });
    view.state
      .facet(hostOf)
      ?.say(on ? i18n.t("codeTools:errorLens.onToast") : i18n.t("codeTools:errorLens.offToast"), true);
    return true;
  },
  "editor.problemHere": (view) => {
    const row = rowAt(view.state, view.state.selection.main.head);
    if (row) open(view, row);
    else view.state.facet(hostOf)?.say(i18n.t("codeTools:errorLens.none"));
    return true;
  },
});
/** Nothing but a reason to draw again (the layer looks at every change that carries an effect). */
const redraw = StateEffect.define<null>();

export const errorLens: Extension = [lensField, tipField, messages, pane, Prec.high(shut)];
