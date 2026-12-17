// The bars of one editor: their elements, what's worked out again when the editor changes (and when, so typing and
// dragging a selection stay quick), showing and fading the thumbs. Measuring and drawing are draw.ts's, the
// pointer and the wheel pointer.ts's.
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { setDiagnosticsEffect } from "@codemirror/lint";
import { getSearchQuery, searchPanelOpen } from "@codemirror/search";
import { COLOURS, changeKey, type Colour, type Tick } from "./marks";
import { live, placeThumbs, readBars, scrollOf, watchTheme, writeBars, type Scroll } from "./draw";
import { pointerDown, pointerMove, pointerUp, wheelOver } from "./pointer";

/** How long the thumbs stay after scrolling stops (ms). */
const LINGER = 900;
/** The cursor marks follow the selection at most this often (ms): a selection dragged with the mouse changes on every
 *  move, and drawing the whole overview again each time made dragging over a long file lag. */
const SEL_MS = 100;

export class Bars {
  vbar: HTMLDivElement;
  hbar: HTMLDivElement;
  vthumb: HTMLDivElement;
  hthumb: HTMLDivElement;
  canvas: HTMLCanvasElement;
  probe: HTMLDivElement;
  /** The marks of each kind (null: to be worked out again). */
  parts: Record<"chg" | "prob" | "find" | "same" | "cur", Tick[] | null> = {
    chg: null,
    prob: null,
    find: null,
    same: null,
    cur: null,
  };
  colours: Partial<Record<Colour, string>> = {};
  coloursFor = "";
  /** What the last measuring found (the scroller's size and where its text starts). */
  geo = { top: 0, vh: 0, left: 0, hw: 0, bottomGap: 0 };
  hovered = false;
  dragging = false;
  lingerTimer = 0;
  heavyTimer = 0;
  lazyTimer = 0;
  selTimer = 0;
  /** Marks to work out again once typing pauses. */
  stale = new Set<"prob" | "find">();
  drag: { axis: "v" | "h"; start: number; from: number; ratio: number; id: number } | null = null;
  /** Where a wheel turned over a bar is taking the text (so quick turns add up). */
  aim: { top: number; left: number; at: number } | null = null;
  lastKeys: { chg: unknown; findQ: unknown; findOpen: boolean } = { chg: null, findQ: null, findOpen: false };

  constructor(readonly view: EditorView) {
    const el = (cls: string, parent: HTMLElement = view.dom) => {
      const d = parent.appendChild(document.createElement("div"));
      d.className = cls;
      return d;
    };
    this.vbar = el("cs-sb cs-sb-v");
    this.canvas = this.vbar.appendChild(document.createElement("canvas"));
    this.vthumb = el("cs-sb-thumb", this.vbar);
    this.hbar = el("cs-sb cs-sb-h");
    this.hthumb = el("cs-sb-thumb", this.hbar);
    for (const b of [this.vbar, this.hbar]) b.setAttribute("aria-hidden", "true");
    // The spans the colours are read from sit in the scroller, where a code theme's problem colours are set.
    this.probe = el("cs-sb-probe", view.scrollDOM);
    for (const c of COLOURS) {
      const s = this.probe.appendChild(document.createElement("span"));
      s.className = `cs-sb-c-${c}`;
    }

    for (const [bar, axis] of [
      [this.vbar, "v"],
      [this.hbar, "h"],
    ] as const) {
      bar.addEventListener("pointerdown", (e) => pointerDown(this, e, axis));
      bar.addEventListener("pointermove", this.move);
      bar.addEventListener("pointerup", this.up);
      bar.addEventListener("pointercancel", this.up);
      bar.addEventListener("lostpointercapture", this.up);
      // (A press on a bar mustn't take the keyboard from the text or start selecting.)
      bar.addEventListener("mousedown", (e) => e.preventDefault());
      bar.addEventListener("wheel", this.wheel, { passive: false });
    }
    view.scrollDOM.addEventListener("scroll", this.scrolled, { passive: true });
    view.dom.addEventListener("pointerenter", this.enter);
    view.dom.addEventListener("pointerleave", this.leave);
    live.add(this.themeChanged);
    watchTheme();
    this.measure();
  }

  update(u: ViewUpdate) {
    const s = u.state;
    let now = false;
    const chg = changeKey(s);
    if (chg !== this.lastKeys.chg) {
      this.lastKeys.chg = chg;
      this.parts.chg = null;
      now = true;
    }
    // The marks that cost something to find again wait for a pause in typing (till then the old ones stay).
    if (u.docChanged || u.transactions.some((t) => t.effects.some((e) => e.is(setDiagnosticsEffect))))
      this.stale.add("prob");
    const open = searchPanelOpen(s),
      q = open ? getSearchQuery(s) : null;
    if (open !== this.lastKeys.findOpen || (q && !(this.lastKeys.findQ && q.eq(this.lastKeys.findQ as never)))) {
      this.lastKeys.findOpen = open;
      this.lastKeys.findQ = q;
      this.parts.find = null;
      this.stale.delete("find");
      now = true;
    } else if (open && u.docChanged) this.stale.add("find");
    if (u.docChanged) {
      this.parts.same = null;
      this.parts.cur = null;
      now = true;
    } else if (u.selectionSet && !this.selTimer)
      this.selTimer = window.setTimeout(() => {
        this.selTimer = 0;
        this.parts.same = null;
        this.parts.cur = null;
        this.measure();
      }, SEL_MS);
    if (u.geometryChanged) now = true;
    // (Classes on the editor change with a code theme's background.)
    if (u.transactions.some((t) => t.reconfigured)) {
      this.coloursFor = "";
      now = true;
    }
    if (this.stale.size) {
      clearTimeout(this.heavyTimer);
      this.heavyTimer = window.setTimeout(() => {
        for (const k of this.stale) this.parts[k] = null;
        this.stale.clear();
        this.measure();
      }, 150);
    }
    if (now) this.measure();
    // Lines measured as they scroll into view move the marks a little: drawn again now and then, not every frame.
    else if ((u.heightChanged || u.viewportChanged) && !this.lazyTimer)
      this.lazyTimer = window.setTimeout(() => {
        this.lazyTimer = 0;
        this.measure();
      }, 120);
  }

  themeChanged = () => {
    this.coloursFor = "";
    this.measure();
  };

  /** Works out where everything goes (in CodeMirror's measuring, with the others) and draws it. */
  measure() {
    this.view.requestMeasure({ key: this, read: (view) => readBars(this, view), write: (m) => writeBars(this, m) });
  }

  // ---- Showing and fading ----
  placing = {
    key: {},
    read: (view: EditorView) => scrollOf(view.scrollDOM),
    write: (s: Scroll) => placeThumbs(this, s),
  };
  shown() {
    // (On the bars, not the editor: CodeMirror sets the editor's classes itself.)
    const on = this.hovered || this.dragging || this.lingerTimer !== 0;
    this.vbar.classList.toggle("shown", on);
    this.hbar.classList.toggle("shown", on);
  }
  enter = () => {
    this.hovered = true;
    this.shown();
  };
  leave = () => {
    this.hovered = false;
    this.shown();
  };
  scrolled = () => {
    this.view.requestMeasure(this.placing);
    clearTimeout(this.lingerTimer);
    this.lingerTimer = window.setTimeout(() => {
      this.lingerTimer = 0;
      this.shown();
    }, LINGER);
    this.shown();
  };
  move = (e: PointerEvent) => pointerMove(this, e);
  up = (e: PointerEvent) => pointerUp(this, e);
  wheel = (e: WheelEvent) => wheelOver(this, e);

  destroy() {
    clearTimeout(this.lingerTimer);
    clearTimeout(this.heavyTimer);
    clearTimeout(this.lazyTimer);
    clearTimeout(this.selTimer);
    live.delete(this.themeChanged);
    this.view.scrollDOM.removeEventListener("scroll", this.scrolled);
    this.view.dom.removeEventListener("pointerenter", this.enter);
    this.view.dom.removeEventListener("pointerleave", this.leave);
    this.vbar.remove();
    this.hbar.remove();
    this.probe.remove();
  }
}
