// Selecting by drawing a box over the file list (Files.tsx), as Windows' Explorer has it: pressed on empty space, or on a
// row beside its icon and name, and dragged, everything the box touches is selected. With Ctrl what it touches is
// switched (in or out of what was selected), with Shift it's added. Near the list's upper or lower edge, or past it, the
// list scrolls along. Escape gives the selection back as it was. A thing's icon and name, and a thing already
// selected, drag the thing itself instead. The mouse only: a finger scrolls.
import { useEffect, useRef, useState } from "react";

interface Item {
  name: string;
  x: number;
  y: number;
  r: number;
  b: number;
}
const MOVED = 4; // (pixels: less is a click)
const EDGE = 24;

export function useDragSelect({
  selected,
  select,
  movable,
}: {
  selected: Set<string>;
  /** The selection as the box changes it; `near` is the thing it began at (where a Shift+click goes on from), at the end. */
  select: (names: Set<string>, near?: string | null) => void;
  /** Whether things can be dragged at all (not a guest's): else the box starts on them too. */
  movable: boolean;
}) {
  const list = useRef<HTMLDivElement>(null),
    box = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState(false);
  /** Pressed where a box begins: the row under the pointer isn't to be dragged (its dragstart asks). */
  const pressed = useRef(false);
  const end = useRef<(() => void) | null>(null);
  const now = useRef({ selected, select });
  now.current = { selected, select };
  useEffect(() => () => end.current?.(), []);

  const onPointerDown = (ev: React.PointerEvent) => {
    const el = list.current,
      on = ev.target as HTMLElement;
    if (!el || ev.button !== 0 || ev.pointerType !== "mouse" || end.current) return;
    const frame = el.getBoundingClientRect();
    if (ev.clientX - frame.left >= el.clientWidth || ev.clientY - frame.top >= el.clientHeight) return; // (the scrollbars)
    if (on.closest("button, input, .dv-head")) return;
    const row = on.closest<HTMLElement>("[data-name]");
    if (row && movable && (now.current.selected.has(row.dataset.name!) || on.closest(".dv-name, .dv-pic, svg"))) return;

    pressed.current = true;
    const before = new Set(now.current.selected),
      id = ev.pointerId;
    const keys = ev.ctrlKey || ev.metaKey ? "switch" : ev.shiftKey ? "add" : "only";
    // (All in the list's own measure, from the top of what it holds, so the box stays where it began as the list scrolls.)
    const inside = (x: number, y: number) => {
      const f = el.getBoundingClientRect();
      return { x: x - f.left + el.scrollLeft, y: y - f.top + el.scrollTop };
    };
    const from = inside(ev.clientX, ev.clientY);
    let at = { x: ev.clientX, y: ev.clientY },
      began = false,
      frameId = 0,
      last = "",
      near: string | null = null;
    let items: Item[] = [],
      measured = "";
    const measure = () => {
      const size = `${el.clientWidth} ${el.scrollHeight}`;
      if (size === measured) return;
      measured = size;
      items = [...el.querySelectorAll<HTMLElement>("[data-name]")].map((n) => {
        const r = n.getBoundingClientRect(),
          p = inside(r.left, r.top);
        return { name: n.dataset.name!, x: p.x, y: p.y, r: p.x + r.width, b: p.y + r.height };
      });
    };
    const draw = () => {
      measure();
      const p = inside(at.x, at.y);
      // (Never past what the list holds, or the box itself would make it longer.)
      const px = Math.max(0, Math.min(p.x, Math.max(el.scrollWidth, el.clientWidth) - 1)),
        py = Math.max(0, Math.min(p.y, Math.max(el.scrollHeight, el.clientHeight) - 1));
      const x = Math.min(from.x, px),
        y = Math.min(from.y, py),
        r = Math.max(from.x, px),
        b = Math.max(from.y, py);
      if (box.current)
        Object.assign(box.current.style, {
          display: "block",
          left: `${x}px`,
          top: `${y}px`,
          width: `${r - x}px`,
          height: `${b - y}px`,
        });
      const hit = items.filter((i) => i.x < r && i.r > x && i.y < b && i.b > y).map((i) => i.name);
      near = (py >= from.y ? hit[0] : hit.at(-1)) ?? null;
      const key = hit.join("\n");
      if (key === last) return;
      last = key;
      const next = keys === "only" ? new Set<string>() : new Set(before);
      for (const n of hit) {
        if (keys === "switch" && before.has(n)) next.delete(n);
        else next.add(n);
      }
      now.current.select(next);
    };
    /** Scrolls while the pointer is at an edge, the faster the farther it is past it. */
    const along = () => {
      const f = el.getBoundingClientRect(),
        top = f.top + (el.querySelector<HTMLElement>(".dv-head")?.offsetHeight || 0);
      const past = at.y < top + EDGE ? at.y - top - EDGE : at.y > f.bottom - EDGE ? at.y - f.bottom + EDGE : 0;
      if (past) {
        const was = el.scrollTop;
        el.scrollTop += Math.sign(past) * Math.min(30, 2 + Math.abs(past) / 5);
        if (el.scrollTop !== was) draw();
      }
      frameId = requestAnimationFrame(along);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (!(e.buttons & 1)) return stop();
      at = { x: e.clientX, y: e.clientY };
      if (!began) {
        if (Math.hypot(at.x - ev.clientX, at.y - ev.clientY) < MOVED) return;
        began = true;
        try {
          el.setPointerCapture(id);
        } catch {
          /* the pointer is gone */
        }
        setDrawing(true);
        last = "\0"; // (so even an empty box clears what was selected)
        frameId = requestAnimationFrame(along);
      }
      draw();
    };
    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", stop);
      removeEventListener("pointercancel", stop);
      removeEventListener("blur", stop);
      removeEventListener("keydown", key, true);
      cancelAnimationFrame(frameId);
      pressed.current = false;
      end.current = null;
      if (!began) return;
      if (box.current) box.current.style.display = "none";
      setDrawing(false);
      if (near) now.current.select(new Set(now.current.selected), near);
      // (The click that ends the drag is no click on the list: it would select one row, or nothing.)
      const swallow = (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
      };
      addEventListener("click", swallow, true);
      setTimeout(() => removeEventListener("click", swallow, true), 0);
    };
    const key = (e: KeyboardEvent) => {
      if (!began) return;
      // (While the box is drawn the keyboard does nothing else to the list: Delete, say.)
      e.stopImmediatePropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      near = null;
      now.current.select(before);
      stop();
    };
    end.current = stop;
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
    addEventListener("pointercancel", stop);
    addEventListener("blur", stop);
    addEventListener("keydown", key, true);
  };

  return { list, box, drawing, pressed, onPointerDown };
}
