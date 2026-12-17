// Measuring and drawing the bars: where they go, the overview's marks on its canvas (at the screen's resolution),
// and the thumbs where the text is scrolled to. Run in CodeMirror's measuring (Bars.measure).
import type { EditorView } from "@codemirror/view";
import { ALPHA, COLOURS, LANE, changeMarks, cursorMarks, findMarks, problemMarks, sameMarks } from "./marks";
import type { Colour, Lane } from "./marks";
import type { Bars } from "./Bars";

/** The bars' sizes (px; the stylesheet has the same), and the shortest a thumb gets. */
export const V = 14,
  H = 11,
  MIN_THUMB = 28;
export const px = (n: number) => `${n}px`;
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** Where the scroller is scrolled to, and its sizes. */
export type Scroll = { sh: number; ch: number; sw: number; cw: number; top: number; left: number };
export const scrollOf = (sc: HTMLElement): Scroll => ({
  sh: sc.scrollHeight,
  ch: sc.clientHeight,
  sw: sc.scrollWidth,
  cw: sc.clientWidth,
  top: sc.scrollTop,
  left: sc.scrollLeft,
});

// ---- The theme's colours for the marks (read from spans the stylesheet colours, again when the theme changes) ----
export const live = new Set<() => void>();
let watching = false;
export function watchTheme() {
  if (watching) return;
  watching = true;
  // (The theme, the scheme and a code theme are classes and data attributes on the page's root.)
  new MutationObserver(() => {
    for (const f of live) f();
  }).observe(document.documentElement, { attributes: true });
}

/** Reads where everything goes (the scroller's size, where its text starts, each mark's place, the colours). */
export function readBars(bars: Bars, view: EditorView) {
  const sc = view.scrollDOM,
    st = view.state;
  const top = sc.offsetTop,
    vh = sc.clientHeight,
    sh = sc.scrollHeight;
  const gut = sc.querySelector<HTMLElement>(":scope > .cm-gutters");
  const left = gut ? gut.offsetWidth : 0;
  const bottomGap = view.dom.clientHeight - (sc.offsetTop + sc.offsetHeight);
  const p = bars.parts;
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
  if (stamp !== bars.coloursFor) {
    colours = {};
    const spans = bars.probe.children;
    for (let i = 0; i < COLOURS.length; i++) colours[COLOURS[i]] = getComputedStyle(spans[i]).color;
    bars.coloursFor = stamp;
  }
  return { top, vh, left, bottomGap, hw: sc.clientWidth - left - V, rects, colours, scroll: scrollOf(sc) };
}
/** Draws what readBars found. */
export function writeBars(bars: Bars, m: ReturnType<typeof readBars>) {
  if (m.colours) bars.colours = m.colours;
  bars.geo = { top: m.top, vh: m.vh, left: m.left, hw: m.hw, bottomGap: m.bottomGap };
  const v = bars.vbar.style,
    h = bars.hbar.style;
  v.top = px(m.top);
  v.height = px(m.vh);
  h.left = px(m.left);
  h.width = px(Math.max(0, m.hw));
  h.bottom = px(m.bottomGap);
  // The overview, at the screen's own resolution.
  const dpr = window.devicePixelRatio || 1,
    cw = Math.round(V * dpr),
    ch = Math.max(1, Math.round(m.vh * dpr)),
    c = bars.canvas;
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
      ctx.fillStyle = bars.colours[colour] || "gray";
      ctx.globalAlpha = ALPHA[colour] ?? 1;
      ctx.fillRect(
        Math.round(x0 * dpr),
        Math.round(y * dpr),
        Math.round((x1 - x0) * dpr),
        Math.max(1, Math.round(hgt * dpr)),
      );
    }
  }
  placeThumbs(bars, m.scroll);
}
/** Puts the thumbs where the text is scrolled to (on every scroll). The scroller's numbers are read with the
 *  editor's own measuring, never after something was written: that would make the browser lay the page out twice. */
export function placeThumbs(bars: Bars, { sh, ch, sw, cw, top, left }: Scroll) {
  const { vh, hw } = bars.geo;
  const vt = thumbOf(ch, sh, top, vh),
    ht = thumbOf(cw, sw, left, hw);
  bars.vthumb.hidden = !vt;
  bars.hbar.hidden = !ht;
  if (vt) {
    bars.vthumb.style.top = px(vt.at);
    bars.vthumb.style.height = px(vt.size);
  }
  if (ht) {
    bars.hthumb.style.left = px(ht.at);
    bars.hthumb.style.width = px(ht.size);
  }
}
/** A thumb's place and length on a track (null: everything fits, no thumb). */
export function thumbOf(seen: number, total: number, at: number, track: number) {
  if (total <= seen + 1 || track <= 0) return null;
  const size = clamp(Math.round((seen / total) * track), Math.min(MIN_THUMB, track / 2), track);
  return { at: Math.round((at / (total - seen)) * (track - size)) || 0, size };
}
