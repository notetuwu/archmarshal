// The viewer's zoom and pan: scroll to zoom towards the pointer, double-click, drag a zoomed picture with the mouse,
// pinch and move with fingers, swipe sideways to the next picture.
import { useEffect, useRef, type RefObject } from "react";
import { getShowing, step } from "./store";

/** Zoom and pan of the picture in `img`, with the wheel and pointer listeners on the dialog and the stage while
 *  `shown`. */
export function usePanZoom(
  dlg: RefObject<HTMLDialogElement | null>,
  stage: RefObject<HTMLDivElement | null>,
  img: RefObject<HTMLImageElement | null>,
  shown: boolean,
) {
  // Zoom and pan live in a ref: the wheel and the fingers move them straight on the element, and a render must not
  // reset them. `dragged`: the last press moved (a drag, not a click). `touched`: the last press was a finger.
  const zoom = useRef({ s: 1, x: 0, y: 0 });
  const dragged = useRef(false),
    touched = useRef(false);

  const apply = () => {
    const el = img.current;
    if (!el) return;
    const { s, x, y } = zoom.current;
    el.style.transform = s === 1 ? "" : `translate(${x}px, ${y}px) scale(${s})`;
    el.classList.toggle("zoomed", s > 1);
  };
  /** Zooms towards the pointer (the point under it stays put); 1 to 8. */
  const zoomAt = (cx: number, cy: number, next: number) => {
    const el = img.current;
    if (!el) return;
    next = Math.min(8, Math.max(1, next));
    const r = el.getBoundingClientRect();
    const px = cx - (r.left + r.width / 2),
      py = cy - (r.top + r.height / 2);
    const z = zoom.current;
    z.x -= px * (next / z.s - 1);
    z.y -= py * (next / z.s - 1);
    z.s = next;
    if (z.s === 1) {
      z.x = 0;
      z.y = 0;
    }
    apply();
  };

  // The wheel and the fingers: native listeners, because React's wheel is passive (it can't be prevented) and the
  // pointers are captured. They read only refs and the module's state, so they're attached once while open.
  useEffect(() => {
    const box = dlg.current,
      stg = stage.current;
    if (!shown || !box || !stg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Over the strip along the bottom, the wheel goes through it sideways.
      const row = (e.target as Element).closest?.(".pv-strip");
      if (row) {
        row.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        return;
      }
      zoomAt(e.clientX, e.clientY, zoom.current.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
    };
    const onDouble = (e: MouseEvent) => {
      if (e.target !== img.current) return;
      e.stopPropagation();
      zoomAt(e.clientX, e.clientY, zoom.current.s > 1 ? 1 : 2.5);
    };
    // A mouse moves a zoomed picture by dragging it.
    const onDown = (e: PointerEvent) => {
      touched.current = e.pointerType === "touch";
      dragged.current = false;
      if (e.pointerType === "touch" || zoom.current.s === 1 || e.target !== img.current) return;
      e.preventDefault();
      const sx = e.clientX - zoom.current.x,
        sy = e.clientY - zoom.current.y;
      const el = img.current;
      el?.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        dragged.current = true;
        zoom.current.x = m.clientX - sx;
        zoom.current.y = m.clientY - sy;
        apply();
      };
      el?.addEventListener("pointermove", move);
      el?.addEventListener("pointerup", () => el.removeEventListener("pointermove", move), { once: true });
    };
    // Fingers: two pinch to zoom, one moves a zoomed picture, and a swipe sideways goes to the next or the one before.
    const fingers = new Map<number, PointerEvent>();
    let swipe: { x: number; y: number } | null = null;
    /** The fingers' middle, and how far apart two of them are. */
    const hold = () => {
      const [a, b = a] = [...fingers.values()];
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    };
    const onStDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      fingers.set(e.pointerId, e);
      stg.setPointerCapture(e.pointerId);
      swipe =
        fingers.size === 1 && zoom.current.s === 1 && (getShowing()?.items.length || 0) > 1
          ? { x: e.clientX, y: e.clientY }
          : null;
    };
    const onStMove = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const was = hold();
      fingers.set(e.pointerId, e);
      const now = hold();
      if (swipe) {
        const dx = e.clientX - swipe.x;
        if (Math.abs(dx) > 8) {
          dragged.current = true;
          const el = img.current;
          if (el) el.style.transform = `translate(${dx}px, 0)`;
        }
        return;
      }
      if (fingers.size > 1 && was.gap) zoomAt(now.x, now.y, zoom.current.s * (now.gap / was.gap));
      if (zoom.current.s > 1) {
        dragged.current = true;
        zoom.current.x += now.x - was.x;
        zoom.current.y += now.y - was.y;
        apply();
      }
    };
    const lift = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || !swipe) return;
      const dx = e.clientX - swipe.x,
        dy = e.clientY - swipe.y;
      swipe = null;
      apply();
      if (e.type === "pointerup" && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
        dragged.current = true;
        step(dx < 0 ? 1 : -1);
      }
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("dblclick", onDouble);
    box.addEventListener("pointerdown", onDown, true);
    stg.addEventListener("pointerdown", onStDown);
    stg.addEventListener("pointermove", onStMove);
    stg.addEventListener("pointerup", lift);
    stg.addEventListener("pointercancel", lift);
    return () => {
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("dblclick", onDouble);
      box.removeEventListener("pointerdown", onDown, true);
      stg.removeEventListener("pointerdown", onStDown);
      stg.removeEventListener("pointermove", onStMove);
      stg.removeEventListener("pointerup", lift);
      stg.removeEventListener("pointercancel", lift);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  return { zoom, dragged, touched, apply };
}
