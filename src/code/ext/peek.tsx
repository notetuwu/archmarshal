// The peek, as VS Code has it: the places a name leads to (its references, its implementations, its definitions when
// there are several) shown in a box that opens in the text, under the line the cursor is on, instead of a list to
// pick from. At the left the code around the chosen place, coloured and with its line numbers, the place marked; at
// the right the places by file (a file folds), the chosen one marked. A click or Up and Down choose another, Enter or
// a double click goes there (its file opens in a tab), Escape closes the box and gives the keyboard back to the text,
// and a double click in the code goes to that line (a single click, the wheel and the scroll bars only look, as in
// VS Code). The box's height is dragged at its bottom edge, and kept.
//
// The language servers (../lsp.ts) find the places and read the files: an open file's text as it is in its tab, any
// other from the disk. They call peekOpen() as soon as they start looking (the box says so), and fill it once they
// have the places. One peek at a time: a new one closes the last. It closes when its file's text changes, and when
// the editor shows another file (its state, kept while the file isn't shown, may still hold it: it's closed when the
// file is shown again, before it's drawn).
//
// The box is a block widget of the editor, drawn by React; the code in it is an editor of its own that can't be
// changed. Its look is in ../css/peek.css.
import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EditorState, Prec, StateEffect, StateField, type Extension, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  closeHoverTooltips,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { LanguageDescription, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { ChevronRight, LoaderCircle, X } from "lucide-react";
import { codeTheme } from "./codeTheme";
import { fileOf } from "./shared";

/** A place in a file as the protocol counts (lines and columns from 0). */
export interface PeekPos {
  line: number;
  character: number;
}
/** A place the peek shows. */
export interface PeekPlace {
  /** Its file as the code view names it (its path on disk when it's in none of the view's folders). */
  path: string;
  /** The file's text (null: it couldn't be read). The places of one file share it. */
  text: string | null;
  from: PeekPos;
  to: PeekPos;
  /** Goes there, or to another place of its file (`at`): its file opens in a tab. */
  go(at?: PeekPos): void;
}
/** Fills a peek that's looking: the places, or a sentence when there are none or the looking failed. */
export type PeekFill = (places: PeekPlace[] | string) => void;

interface Group {
  path: string;
  name: string;
  dir: string;
  text: string | null;
  lines: string[] | null;
  places: Place[];
  open: boolean;
}
interface Place extends PeekPlace {
  group: Group;
}
interface Chosen {
  g: Group;
  p: Place | null;
}

// ---- Its height, kept ----
const KEY = "portal-peek-height";
const MIN_H = 120;
function savedHeight(view: EditorView) {
  const n = Number(localStorage.getItem(KEY));
  return n >= MIN_H ? n : Math.round(view.defaultLineHeight * 15 + 40);
}

// ---- The one peek there is ----
let current: Model | null = null;
class Model {
  phase: "wait" | "message" | "ready" = "wait";
  message = "";
  groups: Group[] = [];
  places: Place[] = [];
  chosen: Chosen | null = null;
  /** The keyboard goes into it when it's first drawn; scrolled into sight once. */
  focus = true;
  shown = false;
  height: number;
  readonly opened = Date.now();
  private subs = new Set<() => void>();
  constructor(
    readonly view: EditorView,
    readonly pos: number,
    readonly what: string,
    public word: string,
    readonly here: { path: string; line: number; ch: number },
  ) {
    this.height = savedHeight(view);
  }
  get live() {
    return current === this && this.view.state.field(peekField, false) === this;
  }
  sub(f: () => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  changed() {
    for (const f of this.subs) f();
  }
  /** Closes it; `focus`: the keyboard goes back to the text. */
  close(focus: boolean) {
    if (current === this) current = null;
    if (this.view.state.field(peekField, false) === this) this.view.dispatch({ effects: setPeek.of(null) });
    if (focus) this.view.focus();
  }
  fill(places: PeekPlace[] | string) {
    if (!this.live) return;
    if (typeof places === "string" || !places.length) {
      this.phase = "message";
      this.message = typeof places === "string" ? places : i18n.t(kindKeys(this.what).none, { ns: "codeTools" });
      return this.changed();
    }
    const byPath = new Map<string, Group>();
    for (const pl of places) {
      let g = byPath.get(pl.path);
      if (!g) {
        const parts = pl.path.split(/[\\/]/),
          text = pl.text == null ? null : pl.text.replace(/\r\n?/g, "\n");
        g = {
          path: pl.path,
          name: parts.pop() || pl.path,
          dir: parts.join("/"),
          text,
          lines: text == null ? null : text.split("\n"),
          places: [],
          open: true,
        };
        byPath.set(pl.path, g);
      }
      g.places.push({ ...pl, group: g });
    }
    this.groups = [...byPath.values()];
    for (const g of this.groups)
      g.places.sort((a, b) => a.from.line - b.from.line || a.from.character - b.from.character);
    this.places = this.groups.flatMap((g) => g.places);
    // (References are all of one name, which may not be the word at the cursor: from a keyword such as `export` the
    // server finds the name's. When their texts agree, the head says that name.)
    if (this.what === "reference") {
      const names = new Set(
        this.places.map((x) =>
          x.from.line === x.to.line ? x.group.lines?.[x.from.line]?.slice(x.from.character, x.to.character) : undefined,
        ),
      );
      const [only] = names;
      if (names.size === 1 && only && /^[\p{L}\p{N}_$#@.-]{1,80}$/u.test(only)) this.word = only;
    }
    // (The place the cursor is on, when it's one of them, as for a name's references; else the first.)
    const h = this.here;
    const p =
      this.places.find(
        (x) =>
          x.path === h.path &&
          x.from.line === h.line &&
          x.from.character <= h.ch &&
          (x.to.line > h.line || x.to.character >= h.ch),
      ) || this.places[0];
    this.chosen = { g: p.group, p };
    if (this.groups.length > 8) for (const g of this.groups) g.open = g === p.group;
    this.phase = "ready";
    this.changed();
  }
  rows(): Chosen[] {
    const out: Chosen[] = [];
    for (const g of this.groups) {
      out.push({ g, p: null });
      if (g.open) for (const p of g.places) out.push({ g, p });
    }
    return out;
  }
  choose(c: Chosen) {
    this.chosen = c;
    this.changed();
  }
  /** Goes to the chosen place (or `at` in its file): the box closes first. */
  go(c: Chosen | null = this.chosen, at?: PeekPos) {
    const p = c?.p || (at && c?.g.places[0]);
    if (!p) return;
    this.close(true);
    p.go(at);
  }
}

// ---- In the editor's state ----
const setPeek = StateEffect.define<Model | null>();
const peekField = StateField.define<Model | null>({
  create: () => null,
  update(m, tr) {
    let set = false;
    for (const e of tr.effects)
      if (e.is(setPeek)) {
        m = e.value;
        set = true;
      }
    // (What it shows was found in the text as it was.)
    if (m && tr.docChanged && !set) m = null;
    return m;
  },
  provide: (f) =>
    EditorView.decorations.compute([f], (s): DecorationSet => {
      const m = s.field(f);
      return m
        ? Decoration.set([
            Decoration.widget({ widget: new PeekWidget(m), block: true, side: 1 }).range(Math.min(m.pos, s.doc.length)),
          ])
        : Decoration.none;
    }),
});

/** Opens a peek under the cursor's line, saying it's looking for `what` ("reference"); what it gives fills it. */
export function peekOpen(view: EditorView, what: string): PeekFill {
  current?.close(false);
  const st = view.state,
    head = st.selection.main.head,
    line = st.doc.lineAt(head),
    word = st.wordAt(head);
  const m = new Model(view, line.to, what, word ? st.sliceDoc(word.from, word.to) : "", {
    path: st.facet(fileOf),
    line: line.number - 1,
    ch: head - line.from,
  });
  current = m;
  // (The box about the name under the pointer would lie over it.)
  view.dispatch({ effects: [setPeek.of(m), closeHoverTooltips] });
  return (places) => m.fill(places);
}

// ---- The widget ----
const roots = new WeakMap<HTMLElement, Root>();
class PeekWidget extends WidgetType {
  constructor(readonly m: Model) {
    super();
  }
  eq(o: PeekWidget) {
    return o.m === this.m;
  }
  get estimatedHeight() {
    return this.m.height;
  }
  toDOM() {
    const dom = document.createElement("div");
    dom.className = "cs-pk";
    dom.style.height = `${this.m.height}px`;
    // (A peek left in a file's state while it wasn't shown is closed before anything of it is drawn.)
    if (current !== this.m) return dom;
    const root = createRoot(dom);
    roots.set(dom, root);
    root.render(<PeekBox m={this.m} dom={dom} />);
    return dom;
  }
  destroy(dom: HTMLElement) {
    const root = roots.get(dom);
    if (root) {
      roots.delete(dom);
      setTimeout(() => root.unmount());
    }
    // (Closed by a change of the text while the keyboard was in it: the keyboard goes back to the text.)
    const view = this.m.view;
    if (dom.contains(document.activeElement))
      queueMicrotask(() => {
        if (document.activeElement === document.body && view.dom.isConnected) view.focus();
      });
  }
  // (Everything in it is its own: the editor around it doesn't take its keys, clicks or selection.)
  ignoreEvent() {
    return true;
  }
}

/** Per editor: the box as wide as the text that's in sight (not the longest line), closing a peek left over, and
 *  Escape in the text closing it. */
const peekView = ViewPlugin.fromClass(
  class {
    private measure = {
      key: "cs-pk-w",
      read: (view: EditorView) => {
        const gutters = view.dom.querySelector<HTMLElement>(".cm-gutters");
        const left = gutters ? gutters.offsetWidth : 0;
        // (Clear of the editor's own scroll bar down the right (scrollbar.ts), which lies over the text: the peek's
        // list has a bar of its own there.)
        const bar = view.dom.querySelector<HTMLElement>(":scope > .cs-sb-v");
        return { left, width: Math.max(200, view.scrollDOM.clientWidth - left - (bar ? bar.offsetWidth : 0)) };
      },
      write: ({ left, width }: { left: number; width: number }, view: EditorView) => {
        view.dom.style.setProperty("--cs-pk-l", `${left}px`);
        view.dom.style.setProperty("--cs-pk-w", `${width}px`);
      },
    };
    constructor(readonly view: EditorView) {
      const m = view.state.field(peekField, false);
      if (m && m !== current)
        queueMicrotask(() => {
          if (view.state.field(peekField, false) === m) view.dispatch({ effects: setPeek.of(null) });
        });
      view.requestMeasure(this.measure);
    }
    update(u: ViewUpdate) {
      const was = u.startState.field(peekField, false),
        now = u.state.field(peekField, false);
      if (was && was !== now && current === was) current = null;
      if (u.geometryChanged || was !== now) u.view.requestMeasure(this.measure);
      // (A box about the name the pointer rested on before the peek opened (asked for by the click that put the cursor
      // there) comes after it and would lie over the text: it's closed when it comes within a moment of opening.)
      if (now && now === current && Date.now() - now.opened < 1500)
        queueMicrotask(() => {
          if (u.view.dom.querySelector(".cm-tooltip-hover")) u.view.dispatch({ effects: closeHoverTooltips });
        });
    }
    destroy() {
      if (current?.view === this.view) current = null;
    }
  },
);
const escape = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      const m = view.state.field(peekField, false);
      if (!m) return false;
      m.close(true);
      return true;
    },
  },
]);

// (Ahead of the editor's own Escape, which would only make a selection a cursor while the peek stays.)
export const peek: Extension = [peekField, peekView, Prec.high(escape)];

// ---- The code at the left: an editor of its own that can't be changed ----
const langs = new Map<string, Promise<LanguageSupport | null>>();
function langFor(path: string) {
  const desc = LanguageDescription.matchFilename(languages, path.split("/").pop() || path);
  if (!desc) return Promise.resolve(null);
  let p = langs.get(desc.name);
  if (!p) {
    p = desc.load().catch(() => null);
    langs.set(desc.name, p);
  }
  return p;
}
const setMarks = StateEffect.define<DecorationSet>();
const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (set, tr) => {
    for (const e of tr.effects) if (e.is(setMarks)) set = e.value;
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const HIT = Decoration.mark({ class: "cs-pk-hit" }),
  HIT_ON = Decoration.mark({ class: "cs-pk-hit on" }),
  LINE_ON = Decoration.line({ class: "cs-pk-at" });
function offset(doc: EditorState["doc"], p: PeekPos) {
  if (p.line >= doc.lines) return doc.length;
  const l = doc.line(p.line + 1);
  return Math.min(l.to, l.from + p.character);
}
function codeState(g: Group) {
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
function centre(pv: EditorView, pos: number) {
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

// ---- The box ----
/** What a peek is for (lsp.ts says "definition", "type definition", "implementation" or "reference"), as whole sentences:
 *  the keys of the codeTools texts, written out. */
const KIND_KEYS = {
  definition: {
    finding: "peek.definition.finding",
    findingAll: "peek.definition.findingAll",
    title: "peek.definition.title",
    titleAll: "peek.definition.titleAll",
    count: "peek.definition.count",
    countAll: "peek.definition.countAll",
    none: "peek.definition.none",
  },
  "type definition": {
    finding: "peek.typeDefinition.finding",
    findingAll: "peek.typeDefinition.findingAll",
    title: "peek.typeDefinition.title",
    titleAll: "peek.typeDefinition.titleAll",
    count: "peek.typeDefinition.count",
    countAll: "peek.typeDefinition.countAll",
    none: "peek.typeDefinition.none",
  },
  implementation: {
    finding: "peek.implementation.finding",
    findingAll: "peek.implementation.findingAll",
    title: "peek.implementation.title",
    titleAll: "peek.implementation.titleAll",
    count: "peek.implementation.count",
    countAll: "peek.implementation.countAll",
    none: "peek.implementation.none",
  },
  reference: {
    finding: "peek.reference.finding",
    findingAll: "peek.reference.findingAll",
    title: "peek.reference.title",
    titleAll: "peek.reference.titleAll",
    count: "peek.reference.count",
    countAll: "peek.reference.countAll",
    none: "peek.reference.none",
  },
};
const kindKeys = (what: string) => KIND_KEYS[what as keyof typeof KIND_KEYS] || KIND_KEYS.reference;

function PeekBox({ m, dom }: { m: Model; dom: HTMLElement }) {
  const { t } = useTranslation("codeTools");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => m.sub(redraw), [m]);
  const box = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null),
    code = useRef<HTMLDivElement>(null);
  const pv = useRef<{ view: EditorView; g: Group } | null>(null);
  const { chosen, phase } = m;
  const shownPlace = chosen ? chosen.p || chosen.g.places[0] : null;

  // The keyboard comes here when it opens; the box is brought into sight once (not past the line it's under).
  useEffect(() => {
    if (m.focus) {
      m.focus = false;
      box.current?.focus({ preventScroll: true });
    }
    if (m.shown) return;
    m.shown = true;
    const view = m.view;
    view.requestMeasure({
      read: () => ({
        box: dom.getBoundingClientRect(),
        port: view.scrollDOM.getBoundingClientRect(),
        line: view.defaultLineHeight,
      }),
      write: ({ box: b, port, line }) => {
        const below = b.bottom - port.bottom + 8,
          room = b.top - port.top - line * 2;
        if (below > 0 && room > 0) view.scrollDOM.scrollTop += Math.min(below, room);
      },
    });
  }, [m, dom]);

  // The code: its file's text, the places in it marked, the chosen one in the middle.
  useEffect(() => {
    if (!shownPlace || !code.current) return;
    const g = shownPlace.group;
    // (A file that couldn't be read has a sentence instead.)
    if (g.text == null) {
      pv.current?.view.destroy();
      pv.current = null;
      return;
    }
    if (!pv.current || pv.current.g !== g) {
      if (pv.current) pv.current.view.setState(codeState(g));
      else pv.current = { view: new EditorView({ parent: code.current, state: codeState(g) }), g };
      pv.current.g = g;
      const view = pv.current.view;
      void langFor(g.path).then((lang) => {
        if (lang && pv.current?.view === view && pv.current.g === g)
          view.dispatch({ effects: StateEffect.appendConfig.of(lang) });
      });
    }
    const view = pv.current.view,
      doc = view.state.doc,
      marks: Range<Decoration>[] = [];
    for (const p of g.places) {
      const from = offset(doc, p.from),
        to = Math.max(from, offset(doc, p.to));
      if (p === shownPlace) marks.push(LINE_ON.range(doc.lineAt(from).from));
      if (to > from) marks.push((p === shownPlace ? HIT_ON : HIT).range(from, to));
    }
    view.dispatch({ effects: setMarks.of(Decoration.set(marks, true)) });
    centre(view, offset(doc, shownPlace.from));
  }, [shownPlace, phase]);
  useEffect(
    () => () => {
      pv.current?.view.destroy();
      pv.current = null;
    },
    [],
  );

  // The chosen row stays in sight in the list (its own scroll only).
  useLayoutEffect(() => {
    const el = list.current,
      row = el?.querySelector<HTMLElement>(".cs-pk-row.on");
    if (!el || !row) return;
    const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientTop + el.scrollTop;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + row.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = top + row.offsetHeight - el.clientHeight;
  });

  const rows = phase === "ready" ? m.rows() : [];
  const at = chosen ? rows.findIndex((r) => r.g === chosen.g && r.p === chosen.p) : -1;
  const keyDown = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (e.target !== box.current && k !== "Escape") return;
    let done = true;
    if (k === "Escape") m.close(true);
    else if (!rows.length || !chosen) done = false;
    else if (k === "ArrowDown") m.choose(rows[Math.min(rows.length - 1, at + 1)]);
    else if (k === "ArrowUp") m.choose(rows[Math.max(0, at - 1)]);
    else if (k === "Home") m.choose(rows[0]);
    else if (k === "End") m.choose(rows[rows.length - 1]);
    else if (k === "PageDown") m.choose(rows[Math.min(rows.length - 1, at + 10)]);
    else if (k === "PageUp") m.choose(rows[Math.max(0, at - 10)]);
    else if (k === "ArrowLeft") {
      if (chosen.p) m.choose({ g: chosen.g, p: null });
      else if (chosen.g.open) {
        chosen.g.open = false;
        m.changed();
      }
    } else if (k === "ArrowRight") {
      if (!chosen.p && !chosen.g.open) {
        chosen.g.open = true;
        m.changed();
      } else if (!chosen.p) m.choose({ g: chosen.g, p: chosen.g.places[0] });
    } else if (k === "Enter" || k === " ") {
      if (chosen.p) m.go();
      else {
        chosen.g.open = !chosen.g.open;
        m.changed();
      }
    } else done = false;
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // The height, dragged at the bottom edge.
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget,
      y0 = e.clientY,
      h0 = m.height,
      max = Math.max(MIN_H, m.view.scrollDOM.clientHeight - 20);
    grip.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      m.height = Math.round(Math.min(max, Math.max(MIN_H, h0 + ev.clientY - y0)));
      dom.style.height = `${m.height}px`;
      m.view.requestMeasure();
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      try {
        localStorage.setItem(KEY, String(m.height));
      } catch {
        /* storage blocked */
      }
      box.current?.focus({ preventScroll: true });
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };

  // The code is only looked at: a press keeps the keyboard in the box, and a double click on a line goes there. Its
  // scroll bars, and anywhere that isn't the text or its line numbers, do nothing of the sort.
  const onLines = (e: React.MouseEvent) => {
    const view = pv.current?.view,
      el = e.target as Element | null;
    if (!view || !el) return false;
    const r = view.scrollDOM.getBoundingClientRect();
    if (e.clientX - r.left >= view.scrollDOM.clientWidth || e.clientY - r.top >= view.scrollDOM.clientHeight)
      return false;
    return view.contentDOM.contains(el) || !!el.closest?.(".cm-gutters");
  };
  const codeDown = (e: React.MouseEvent) => {
    if (!onLines(e)) return;
    e.preventDefault();
    box.current?.focus({ preventScroll: true });
  };
  const codeDouble = (e: React.MouseEvent) => {
    if (e.button !== 0 || !onLines(e) || !pv.current || !chosen || pv.current.g.text == null) return;
    const view = pv.current.view,
      pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos == null) return;
    const line = view.state.doc.lineAt(pos);
    m.go(chosen, { line: line.number - 1, character: pos - line.from });
  };

  const n = m.places.length,
    files = m.groups.length,
    k = kindKeys(m.what),
    name = m.word;
  const count = name ? t(k.count, { count: n, name }) : t(k.countAll, { count: n });
  const g = shownPlace?.group;
  return (
    <div
      className="cs-pk-box"
      ref={box}
      tabIndex={0}
      onKeyDown={keyDown}
      onMouseDown={(e) => {
        if (e.target === box.current) e.preventDefault();
      }}
      onContextMenu={
        (e) => e.preventDefault() /* (the editor's menu is about the text, and the browser's has nothing for it) */
      }
    >
      <div className="cs-pk-head">
        {phase === "ready" && g ? (
          <span className="cs-pk-where" title={`${g.path}:${shownPlace!.from.line + 1}`}>
            <b>{g.name}</b>
            <span className="cs-pk-dl">
              {g.dir ? `${g.dir} · ` : ""}
              {t("peek.line", { line: shownPlace!.from.line + 1 })}
            </span>
          </span>
        ) : phase === "wait" ? (
          <span className="cs-pk-where">
            <LoaderCircle className="spin" />
            <span>{name ? t(k.finding, { name }) : t(k.findingAll)}</span>
          </span>
        ) : (
          <span className="cs-pk-where">
            <span>{name ? t(k.title, { name }) : t(k.titleAll)}</span>
          </span>
        )}
        {phase === "ready" && (
          <span className="cs-pk-count">{files > 1 ? `${count} · ${t("peek.files", { count: files })}` : count}</span>
        )}
        <button
          type="button"
          className="icon-btn"
          title={t("common:actions.closeEscTip")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => m.close(true)}
        >
          <X />
        </button>
      </div>
      {phase !== "ready" ? (
        <div className="cs-pk-note">{phase === "wait" ? t("peek.waiting") : m.message}</div>
      ) : (
        <div className="cs-pk-body">
          <div
            className="cs-pk-code"
            ref={code}
            onMouseDown={codeDown}
            onDoubleClick={codeDouble}
            title={g?.text == null ? undefined : t("peek.codeTip")}
          >
            {g?.text == null && <div className="cs-pk-note">{t("peek.unreadable", { file: g?.name })}</div>}
          </div>
          <div className="cs-pk-list" ref={list} role="tree" aria-label={count}>
            {rows.map((r) => {
              const on = r.g === chosen?.g && r.p === chosen?.p;
              if (!r.p)
                return (
                  <div
                    key={`f:${r.g.path}`}
                    role="treeitem"
                    aria-expanded={r.g.open}
                    aria-selected={on}
                    className={`cs-pk-row cs-pk-file${on ? " on" : ""}`}
                    title={r.g.path}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      box.current?.focus({ preventScroll: true });
                      r.g.open = !r.g.open;
                      m.choose({ g: r.g, p: null });
                    }}
                  >
                    <ChevronRight className={`cs-chev${r.g.open ? " open" : ""}`} />
                    <b>{r.g.name}</b>
                    <span className="cs-pk-dir">{r.g.dir}</span>
                    <span className="count">{r.g.places.length}</span>
                  </div>
                );
              const p = r.p;
              return (
                <div
                  key={`p:${p.path}:${p.from.line}:${p.from.character}:${p.to.line}:${p.to.character}`}
                  role="treeitem"
                  aria-selected={on}
                  className={`cs-pk-row cs-pk-place${on ? " on" : ""}`}
                  title={t("peek.placeTip", { line: p.from.line + 1 })}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    box.current?.focus({ preventScroll: true });
                    if (e.detail >= 2) m.go(r);
                    else m.choose(r);
                  }}
                >
                  <LineText p={p} />
                  <span className="cs-pk-ln">{p.from.line + 1}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="cs-pk-grip" title={t("git.resizeTip")} onPointerDown={drag} />
    </div>
  );
}

/** A place's line in the list, its name marked (the start cut when the name is far along). */
function LineText({ p }: { p: Place }) {
  const line = p.group.lines?.[p.from.line];
  if (line == null) return <span className="cs-pk-text">(line {p.from.line + 1})</span>;
  const lead = line.length - line.trimStart().length;
  let a = Math.max(lead, Math.min(line.length, p.from.character)),
    b = p.to.line === p.from.line ? Math.max(a, Math.min(line.length, p.to.character)) : line.length;
  // (The list is narrow: the name is kept in sight, a few letters before it shown.)
  let start = lead,
    pre = "";
  if (a - start > 14) {
    start = a - 8;
    pre = "…";
  }
  a -= start;
  b -= start;
  const t = line.slice(start).trimEnd();
  return (
    <span className="cs-pk-text">
      {pre}
      {t.slice(0, a)}
      <mark>{t.slice(a, b)}</mark>
      {t.slice(b)}
    </span>
  );
}
