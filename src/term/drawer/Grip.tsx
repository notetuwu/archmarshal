// The grip along the top of the panel: dragged to make it taller or shorter (kept), double-clicked for the usual
// height. While the panel is away it lies along the window's bottom edge, and pulling it up opens the panel; dragged
// back down far enough, the panel folds away again.
import type { PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { setPanel } from "../panel";
import { H_MIN, H_OR } from "./store";
import type { Size } from "./useDrawerSize";

/** Lower than this the panel isn't meant to be open. */
const AWAY = 60;

export function Grip({ size, open }: { size: Size; open: boolean }) {
  const { t: tr } = useTranslation("projects");
  const { h, setH, max, setMax, room } = size;
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget,
      y0 = e.clientY,
      h0 = !open ? 0 : max && room ? room : h;
    let last = h,
      isOpen = open;
    // (Held by the grip, so an app's page under the pointer doesn't take the drag.)
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: globalThis.PointerEvent) => {
      const to = h0 + y0 - ev.clientY;
      if (Math.abs(ev.clientY - y0) < 3 && isOpen === open) return;
      setMax(false);
      if (to >= AWAY !== isOpen) {
        isOpen = to >= AWAY;
        setPanel({ open: isOpen });
      }
      if (isOpen) setH((last = Math.max(H_MIN, Math.min(window.innerHeight - 140, to))));
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      // (Folded away by dragging, it opens again as tall as it was.)
      if (isOpen) localStorage.setItem("term-h", String(last));
      else setH(h);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div
      className="term-grip"
      role="separator"
      aria-orientation="horizontal"
      title={tr(open ? "drawer.resizeTip" : "drawer.pullTip")}
      onPointerDown={down}
      onDoubleClick={() => {
        setMax(false);
        setH(H_OR);
        localStorage.setItem("term-h", String(H_OR));
        setPanel({ open: true });
      }}
    />
  );
}
