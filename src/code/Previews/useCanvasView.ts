// Where a picture on the preview canvas is (zoom and place), and the wheel, dragging, double click and keys that move
// it: the state and handlers behind Canvas.tsx.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ZOOMS, clamp } from "./zoom";

export function useCanvasView() {
  const box = useRef<HTMLDivElement>(null);
  /** Where the picture is: null while it's made to fit (in the middle); else its zoom and where its top left corner
   *  is in the box. */
  const [view, setView] = useState<{ z: number; x: number; y: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = size && room.w ? Math.min(1, (room.w - 48) / size.w, (room.h - 48) / size.h) || 1 : 1;
  const fitted = useMemo(
    () => ({ z: fit, x: size ? (room.w - size.w * fit) / 2 : 0, y: size ? (room.h - size.h * fit) / 2 : 0 }),
    [fit, size, room],
  );
  const now = view ?? fitted;
  /** The latest of these, for the listeners below (they're set up once). */
  const live = useRef({ now, size, room });
  live.current = { now, size, room };
  /** Kept in sight: it can be moved anywhere, as long as a strip of it stays inside the box. */
  const held = (v: { z: number; x: number; y: number }) => {
    const { size: s, room: r } = live.current;
    if (!s) return v;
    const w = s.w * v.z,
      h = s.h * v.z;
    const keep = (len: number, space: number) => Math.min(80, len, space);
    const lim = (at: number, len: number, space: number) => clamp(at, keep(len, space) - len, space - keep(len, space));
    return { z: v.z, x: lim(v.x, w, r.w), y: lim(v.y, h, r.h) };
  };
  /** To a zoom, keeping the point of the picture under (px, py) of the box where it is (the box's middle by default). */
  const zoomTo = useCallback((z: number, px?: number, py?: number) => {
    const { now: at, room: r } = live.current,
      to = clamp(z, ZOOMS[0], ZOOMS[ZOOMS.length - 1]);
    const cx = px ?? r.w / 2,
      cy = py ?? r.h / 2;
    setView(held({ z: to, x: cx - ((cx - at.x) / at.z) * to, y: cy - ((cy - at.y) / at.z) * to }));
  }, []);
  const step = useCallback(
    (dir: number) => {
      const z = live.current.now.z;
      zoomTo(
        dir > 0
          ? (ZOOMS.find((v) => v > z * 1.01) ?? ZOOMS[ZOOMS.length - 1])
          : ([...ZOOMS].reverse().find((v) => v < z * 0.99) ?? ZOOMS[0]),
      );
    },
    [zoomTo],
  );
  // The wheel zooms at the pointer (not the page: the listener has to be able to stop it). A mouse's notch is a fixed
  // step; a touchpad sends many small ones, and its pinch comes as the wheel with Ctrl.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(),
        lines = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomTo(
        live.current.now.z * Math.exp(-clamp(lines, -240, 240) * (e.ctrlKey ? 0.01 : 0.0022)),
        e.clientX - r.left,
        e.clientY - r.top,
      );
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomTo]);
  // Dragging moves it (with the mouse, a pen or a finger).
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    (e.currentTarget.parentElement as HTMLElement | null)?.focus({ preventScroll: true });
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      ox: live.current.now.x,
      oy: live.current.now.y,
      moved: false,
    };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    setView(held({ z: live.current.now.z, x: d.ox + dx, y: d.oy + dy }));
  };
  const up = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) {
      drag.current = null;
      setDragging(false);
    }
  };
  /** A double click: to its real size at that point, or back to fitting. */
  const twice = (e: React.MouseEvent) => {
    if (view && Math.abs(view.z - 1) < 0.001) return setView(null);
    const r = e.currentTarget.getBoundingClientRect();
    zoomTo(1, e.clientX - r.left, e.clientY - r.top);
  };
  const keys = (e: React.KeyboardEvent) => {
    const by = e.shiftKey ? 200 : 60,
      arrows: Record<string, [number, number]> = {
        ArrowLeft: [by, 0],
        ArrowRight: [-by, 0],
        ArrowUp: [0, by],
        ArrowDown: [0, -by],
      };
    if (arrows[e.key] && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const n = live.current.now;
      return setView(held({ z: n.z, x: n.x + arrows[e.key][0], y: n.y + arrows[e.key][1] }));
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      step(1);
    } else if (e.key === "-") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "0") {
      e.preventDefault();
      setView(null);
    } else if (e.key === "1") {
      e.preventDefault();
      zoomTo(1);
    }
  };
  const w = size ? Math.max(1, size.w * now.z) : 0,
    h = size ? Math.max(1, size.h * now.z) : 0;
  const canMove = !!size && (w > room.w || h > room.h || !!view);
  return {
    box,
    view,
    setView,
    size,
    setSize,
    room,
    now,
    dragging,
    zoomTo,
    step,
    down,
    move,
    up,
    twice,
    keys,
    w,
    h,
    canMove,
  };
}
