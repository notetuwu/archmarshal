// The peek's keys while the keyboard is in its box: Up and Down (and Home, End, a page) choose a place, Left and
// Right fold and unfold a file, Enter goes there, Escape closes.
import type { Model } from "./model";
import type { Chosen } from "./types";

/** `rows`: the list's rows as shown; `box`: the peek's box (only keys pressed on it, Escape anywhere in it). */
export function peekKeyDown(e: React.KeyboardEvent, m: Model, rows: Chosen[], box: HTMLElement | null) {
  const chosen = m.chosen,
    at = chosen ? rows.findIndex((r) => r.g === chosen.g && r.p === chosen.p) : -1;
  const k = e.key;
  if (e.target !== box && k !== "Escape") return;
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
}
