// Dragging a bar's thumb, clicking its track (the thumb's middle goes there, and dragging goes on from there), and
// the wheel over a bar, passed on to the text (the bars aren't in the scroller).
import { clamp, thumbOf } from "./draw";
import type { Bars } from "./Bars";

/** A press on a bar: on the thumb, it starts dragging it; on the track, the text jumps there first. */
export function pointerDown(bars: Bars, e: PointerEvent, axis: "v" | "h") {
  // (Not prevented here: that would keep the mousedown away, whose prevented default keeps the keyboard in the text.)
  if (e.button !== 0) return;
  const sc = bars.view.scrollDOM,
    bar = axis === "v" ? bars.vbar : bars.hbar,
    thumbEl = axis === "v" ? bars.vthumb : bars.hthumb;
  const track = axis === "v" ? bars.geo.vh : bars.geo.hw;
  const seen = axis === "v" ? sc.clientHeight : sc.clientWidth,
    total = axis === "v" ? sc.scrollHeight : sc.scrollWidth;
  const t = thumbOf(seen, total, axis === "v" ? sc.scrollTop : sc.scrollLeft, track);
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
  bars.aim = null;
  bars.drag = { axis, start: pos, from, ratio, id: e.pointerId };
  try {
    bar.setPointerCapture(e.pointerId);
  } catch {
    /* pointer already gone */
  }
  bars.dragging = true;
  bar.classList.add("dragging");
  bars.shown();
}
export function pointerMove(bars: Bars, e: PointerEvent) {
  const d = bars.drag;
  if (!d || e.pointerId !== d.id) return;
  const bar = d.axis === "v" ? bars.vbar : bars.hbar,
    r = bar.getBoundingClientRect();
  const pos = d.axis === "v" ? e.clientY - r.top : e.clientX - r.left,
    to = d.from + (pos - d.start) * d.ratio;
  if (d.axis === "v") bars.view.scrollDOM.scrollTop = to;
  else bars.view.scrollDOM.scrollLeft = to;
}
export function pointerUp(bars: Bars, e: PointerEvent) {
  if (!bars.drag || e.pointerId !== bars.drag.id) return;
  const bar = bars.drag.axis === "v" ? bars.vbar : bars.hbar;
  bars.drag = null;
  bars.dragging = false;
  bar.classList.remove("dragging");
  if (bar.hasPointerCapture?.(e.pointerId)) bar.releasePointerCapture(e.pointerId);
  bars.shown();
}
/** The wheel over a bar. */
export function wheelOver(bars: Bars, e: WheelEvent) {
  if (e.ctrlKey) return; // (zooming the page)
  e.preventDefault();
  const sc = bars.view.scrollDOM;
  // (Firefox gives lines when deltaMode is read first, as here; pages and lines become pixels.)
  const mode = e.deltaMode,
    unit = mode === 1 ? bars.view.defaultLineHeight : mode === 2 ? sc.clientHeight : 1;
  let dx = e.deltaX * unit,
    dy = e.deltaY * unit;
  if (e.shiftKey && !dx) {
    dx = dy;
    dy = 0;
  }
  const now = performance.now(),
    recent = bars.aim && now - bars.aim.at < 250 ? bars.aim : null;
  const top = clamp((recent ? recent.top : sc.scrollTop) + dy, 0, sc.scrollHeight - sc.clientHeight);
  const left = clamp((recent ? recent.left : sc.scrollLeft) + dx, 0, sc.scrollWidth - sc.clientWidth);
  // A mouse wheel's notches glide, as the browser's own scrolling does; a touchpad's small steps follow at once.
  const notch = mode !== 0 || Math.abs(e.deltaY) >= 50 || Math.abs(e.deltaX) >= 50;
  bars.aim = notch ? { top, left, at: now } : null;
  sc.scrollTo({ top, left, behavior: notch ? "smooth" : "instant" });
}
