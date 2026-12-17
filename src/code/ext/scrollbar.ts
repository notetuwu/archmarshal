// The editor's own scrollbars, drawn the same in every browser and wide enough to grab, as VS Code's are: a bar down
// the right (14 px) and one along the bottom (11 px) while the text is wider than the pane. Scrolling itself stays
// the browser's (the wheel, the touchpad and the keys scroll as smoothly as ever); only the bars are ours: the
// browser's own are hidden (scrollbar.css) and these follow where the text is scrolled to. The thumb can be dragged,
// a click on the track jumps there (and can be dragged on from there), and the wheel over a bar scrolls the text.
// The thumbs show while the pointer is over the editor or it's being scrolled, and fade a moment after.
//
// Inside the bar down the right is VS Code's overview: a canvas with a mark for every line changed since the last
// commit (at the left; the diff view's changes when it's on), a match of the find field while it's open and the
// selection's other occurrences (in the middle), every error and warning (at the right), and a line across where each
// cursor is. Marks are placed by where their line is drawn, so folded code, the diff view's removed lines and wrapped
// lines are counted as they are seen. Their colours are read from the stylesheet (so they follow the theme and a code
// theme's background) and redrawn only when something they show changes.
import type { EditorState, Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { forEachDiagnostic, setDiagnosticsEffect } from "@codemirror/lint";
import { SearchCursor, getSearchQuery, searchPanelOpen } from "@codemirror/search";
import { getChunks } from "@codemirror/merge";
import { changeTicks } from "../cm-changes";

/** The bars' sizes (px; the stylesheet has the same), and the shortest a thumb gets. */
const V = 14,
  H = 11,
  MIN_THUMB = 28;
/** How long the thumbs stay after scrolling stops (ms). */
const LINGER = 900;
/** The cursor marks follow the selection at most this often (ms): a selection dragged with the mouse changes on every
 *  move, and drawing the whole overview again each time made dragging over a long file lag. */
const SEL_MS = 100;
/** At most this many marks of a kind (more say nothing a bar 1000 px high could show). */
const MAX_FIND = 5000,
  MAX_SAME = 2000,
  MAX_PROBLEMS = 2000;

/** Where a mark goes across the bar: changes at the left, find and occurrences in the middle, problems at the right. */
const LANE = { chg: [0, 4], mid: [4, 9], prob: [9, 14], all: [0, 14] } as const;
type Lane = keyof typeof LANE;
const COLOURS = ["add", "mod", "del", "error", "warning", "find", "same", "cursor"] as const;
type Colour = (typeof COLOURS)[number];
/** How see-through a kind of mark is drawn (1 where not said). */
const ALPHA: Partial<Record<Colour, number>> = { find: 0.85, same: 0.55, cursor: 0.85 };
/** A mark: from the line `from` is on to the line `to` is on. */
interface Tick {
  from: number;
  to: number;
  lane: Lane;
  colour: Colour;
}

// ---- What the marks are ----
function changeMarks(state: EditorState): Tick[] {
  const diff = getChunks(state);
  if (diff && diff.chunks.length) {
    // (The diff view: its chunks are in the text as it is now.)
    const len = state.doc.length;
    return diff.chunks
      .slice(0, 2000)
      .map((c) => ({
        from: Math.min(c.fromB, len),
        to: Math.min(Math.max(c.fromB, c.toB - 1), len),
        lane: "chg" as const,
        colour: (c.fromB >= c.toB ? "del" : c.fromA >= c.toA ? "add" : "mod") as Colour,
      }));
  }
  return changeTicks(state).map((t) => ({ from: t.from, to: t.to, lane: "chg" as const, colour: t.kind }));
}
function problemMarks(state: EditorState): Tick[] {
  // Errors and warnings only (as VS Code's bar has them); the errors drawn last, over the warnings.
  const errors: Tick[] = [],
    warnings: Tick[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    if (d.severity !== "error" && d.severity !== "warning") return;
    const list = d.severity === "error" ? errors : warnings;
    if (list.length < MAX_PROBLEMS) list.push({ from, to: Math.max(from, to - 1), lane: "prob", colour: d.severity });
  });
  return [...warnings, ...errors];
}
function findMarks(state: EditorState): Tick[] {
  if (!searchPanelOpen(state)) return [];
  const q = getSearchQuery(state);
  if (!q.valid || !q.search) return [];
  const out: Tick[] = [],
    cur = q.getCursor(state);
  for (let r = cur.next(); !r.done && out.length < MAX_FIND; r = cur.next())
    out.push({ from: r.value.from, to: r.value.from, lane: "mid", colour: "find" });
  return out;
}
function sameMarks(state: EditorState): Tick[] {
  const sel = state.selection.main;
  if (sel.empty || sel.to - sel.from > 200) return [];
  const text = state.sliceDoc(sel.from, sel.to);
  if (!text.trim() || text.includes("\n")) return [];
  const out: Tick[] = [],
    cur = new SearchCursor(state.doc, text);
  for (cur.next(); !cur.done && out.length < MAX_SAME; cur.next())
    out.push({ from: cur.value.from, to: cur.value.from, lane: "mid", colour: "same" });
  return out.length > 1 ? out : [];
}
const cursorMarks = (state: EditorState): Tick[] =>
  state.selection.ranges.slice(0, 50).map((r) => ({ from: r.head, to: r.head, lane: "all", colour: "cursor" }));

// ---- The theme's colours for the marks (read from spans the stylesheet colours, again when the theme changes) ----
const live = new Set<() => void>();
let watching = false;
function watchTheme() {
  if (watching) return;
  watching = true;
  // (The theme, the scheme and a code theme are classes and data attributes on the page's root.)
  new MutationObserver(() => {
    for (const f of live) f();
  }).observe(document.documentElement, { attributes: true });
}

const px = (n: number) => `${n}px`;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

class Bars {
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
      bar.addEventListener("pointerdown", (e) => this.down(e, axis));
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
    this.view.requestMeasure({ key: this, read: (view) => this.read(view), write: (m) => this.write(m) });
  }
  read(view: EditorView) {
    const sc = view.scrollDOM,
      st = view.state;
    const top = sc.offsetTop,
      vh = sc.clientHeight,
      sh = sc.scrollHeight;
    const gut = sc.querySelector<HTMLElement>(":scope > .cm-gutters");
    const left = gut ? gut.offsetWidth : 0;
    const bottomGap = view.dom.clientHeight - (sc.offsetTop + sc.offsetHeight);
    const p = this.parts;
    p.chg ??= changeMarks(st);
    p.prob ??= problemMarks(st);
    p.find ??= findMarks(st);
    p.same ??= sameMarks(st);
    p.cur ??= cursorMarks(st);
    // Where the text's first line is in the scroller's own height (the content's padding, a panel in the text…).
    const docTop = view.documentTop - sc.getBoundingClientRect().top + sc.scrollTop;
    const scale = sh > 0 ? vh / sh : 0;
    const rects: [Lane, Colour, number, number][] = [];
    const len = st.doc.length;
    for (const list of [p.chg, p.same, p.find, p.prob, p.cur])
      for (const t of list) {
        const a = view.lineBlockAt(clamp(t.from, 0, len)),
          b = t.to === t.from ? a : view.lineBlockAt(clamp(t.to, 0, len));
        rects.push([t.lane, t.colour, (docTop + a.top) * scale, (docTop + b.bottom) * scale]);
      }
    let colours: Partial<Record<Colour, string>> | null = null;
    const root = document.documentElement,
      stamp = `${root.className}|${root.getAttribute("style")}|${JSON.stringify(root.dataset)}|${view.dom.className}`;
    if (stamp !== this.coloursFor) {
      colours = {};
      const spans = this.probe.children;
      for (let i = 0; i < COLOURS.length; i++) colours[COLOURS[i]] = getComputedStyle(spans[i]).color;
      this.coloursFor = stamp;
    }
    return { top, vh, left, bottomGap, hw: sc.clientWidth - left - V, rects, colours, scroll: scrollOf(sc) };
  }
  write(m: ReturnType<Bars["read"]>) {
    if (m.colours) this.colours = m.colours;
    this.geo = { top: m.top, vh: m.vh, left: m.left, hw: m.hw, bottomGap: m.bottomGap };
    const v = this.vbar.style,
      h = this.hbar.style;
    v.top = px(m.top);
    v.height = px(m.vh);
    h.left = px(m.left);
    h.width = px(Math.max(0, m.hw));
    h.bottom = px(m.bottomGap);
    // The overview, at the screen's own resolution.
    const dpr = window.devicePixelRatio || 1,
      cw = Math.round(V * dpr),
      ch = Math.max(1, Math.round(m.vh * dpr)),
      c = this.canvas;
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, cw, ch);
      for (const [lane, colour, y0, y1] of m.rects) {
        const [x0, x1] = LANE[lane],
          tall = colour === "cursor" ? 2 : 3;
        const y = Math.min(y0, m.vh - tall),
          hgt = Math.max(tall, colour === "cursor" ? 0 : y1 - y0);
        ctx.fillStyle = this.colours[colour] || "gray";
        ctx.globalAlpha = ALPHA[colour] ?? 1;
        ctx.fillRect(
          Math.round(x0 * dpr),
          Math.round(y * dpr),
          Math.round((x1 - x0) * dpr),
          Math.max(1, Math.round(hgt * dpr)),
        );
      }
    }
    this.place(m.scroll);
  }
  /** Puts the thumbs where the text is scrolled to (on every scroll). The scroller's numbers are read with the
   *  editor's own measuring, never after something was written: that would make the browser lay the page out twice. */
  place({ sh, ch, sw, cw, top, left }: Scroll) {
    const { vh, hw } = this.geo;
    const vt = this.thumb(ch, sh, top, vh),
      ht = this.thumb(cw, sw, left, hw);
    this.vthumb.hidden = !vt;
    this.hbar.hidden = !ht;
    if (vt) {
      this.vthumb.style.top = px(vt.at);
      this.vthumb.style.height = px(vt.size);
    }
    if (ht) {
      this.hthumb.style.left = px(ht.at);
      this.hthumb.style.width = px(ht.size);
    }
  }
  /** A thumb's place and length on a track (null: everything fits, no thumb). */
  thumb(seen: number, total: number, at: number, track: number) {
    if (total <= seen + 1 || track <= 0) return null;
    const size = clamp(Math.round((seen / total) * track), Math.min(MIN_THUMB, track / 2), track);
    return { at: Math.round((at / (total - seen)) * (track - size)) || 0, size };
  }

  // ---- Showing and fading ----
  placing = { key: {}, read: (view: EditorView) => scrollOf(view.scrollDOM), write: (s: Scroll) => this.place(s) };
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

  // ---- Dragging, and clicking the track ----
  down(e: PointerEvent, axis: "v" | "h") {
    // (Not prevented here: that would keep the mousedown away, whose prevented default keeps the keyboard in the text.)
    if (e.button !== 0) return;
    const sc = this.view.scrollDOM,
      bar = axis === "v" ? this.vbar : this.hbar,
      thumbEl = axis === "v" ? this.vthumb : this.hthumb;
    const track = axis === "v" ? this.geo.vh : this.geo.hw;
    const seen = axis === "v" ? sc.clientHeight : sc.clientWidth,
      total = axis === "v" ? sc.scrollHeight : sc.scrollWidth;
    const t = this.thumb(seen, total, axis === "v" ? sc.scrollTop : sc.scrollLeft, track);
    if (!t) return;
    const r = bar.getBoundingClientRect(),
      pos = axis === "v" ? e.clientY - r.top : e.clientX - r.left;
    const ratio = (total - seen) / Math.max(1, track - t.size);
    let from = axis === "v" ? sc.scrollTop : sc.scrollLeft;
    if (e.target !== thumbEl) {
      // A click on the track: the thumb's middle goes there (as VS Code does), and dragging goes on from there.
      from = clamp((pos - t.size / 2) * ratio, 0, total - seen);
      if (axis === "v") sc.scrollTop = from;
      else sc.scrollLeft = from;
    }
    this.aim = null;
    this.drag = { axis, start: pos, from, ratio, id: e.pointerId };
    try {
      bar.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone */
    }
    this.dragging = true;
    bar.classList.add("dragging");
    this.shown();
  }
  move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const bar = d.axis === "v" ? this.vbar : this.hbar,
      r = bar.getBoundingClientRect();
    const pos = d.axis === "v" ? e.clientY - r.top : e.clientX - r.left,
      to = d.from + (pos - d.start) * d.ratio;
    if (d.axis === "v") this.view.scrollDOM.scrollTop = to;
    else this.view.scrollDOM.scrollLeft = to;
  };
  up = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const bar = this.drag.axis === "v" ? this.vbar : this.hbar;
    this.drag = null;
    this.dragging = false;
    bar.classList.remove("dragging");
    if (bar.hasPointerCapture?.(e.pointerId)) bar.releasePointerCapture(e.pointerId);
    this.shown();
  };

  // ---- The wheel over a bar (the bars aren't in the scroller, so it's passed on) ----
  wheel = (e: WheelEvent) => {
    if (e.ctrlKey) return; // (zooming the page)
    e.preventDefault();
    const sc = this.view.scrollDOM;
    // (Firefox gives lines when deltaMode is read first, as here; pages and lines become pixels.)
    const mode = e.deltaMode,
      unit = mode === 1 ? this.view.defaultLineHeight : mode === 2 ? sc.clientHeight : 1;
    let dx = e.deltaX * unit,
      dy = e.deltaY * unit;
    if (e.shiftKey && !dx) {
      dx = dy;
      dy = 0;
    }
    const now = performance.now(),
      recent = this.aim && now - this.aim.at < 250 ? this.aim : null;
    const top = clamp((recent ? recent.top : sc.scrollTop) + dy, 0, sc.scrollHeight - sc.clientHeight);
    const left = clamp((recent ? recent.left : sc.scrollLeft) + dx, 0, sc.scrollWidth - sc.clientWidth);
    // A mouse wheel's notches glide, as the browser's own scrolling does; a touchpad's small steps follow at once.
    const notch = mode !== 0 || Math.abs(e.deltaY) >= 50 || Math.abs(e.deltaX) >= 50;
    this.aim = notch ? { top, left, at: now } : null;
    sc.scrollTo({ top, left, behavior: notch ? "smooth" : "instant" });
  };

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
/** Where the scroller is scrolled to, and its sizes. */
type Scroll = { sh: number; ch: number; sw: number; cw: number; top: number; left: number };
const scrollOf = (sc: HTMLElement): Scroll => ({
  sh: sc.scrollHeight,
  ch: sc.clientHeight,
  sw: sc.scrollWidth,
  cw: sc.clientWidth,
  top: sc.scrollTop,
  left: sc.scrollLeft,
});
/** What the change marks come from (the same object while they're the same). */
const changeKey = (s: EditorState) => getChunks(s)?.chunks ?? changeTicks(s);

/** The editor's class that hides the browser's own bars (only where ours are). */
const own = EditorView.editorAttributes.of({ class: "cs-sb-own" });
/** Going to a place keeps it out from under the bars. */
const margins = EditorView.scrollMargins.of(() => ({ right: V, bottom: H }));
export const scrollbar: Extension = [ViewPlugin.fromClass(Bars), own, margins];
