// The grip along the top of the terminal drawer: dragged to make it taller or shorter (kept), double-clicked for the
// usual height.
import { useTranslation } from "react-i18next";
import { H_MIN, H_OR } from "./store";
import type { Size } from "./useDrawerSize";

export function Grip({ size }: { size: Size }) {
  const { t: tr } = useTranslation("projects");
  const { h, setH, max, setMax, room } = size;
  return (
    <div
      className="term-grip"
      title={tr("drawer.resizeTip")}
      onPointerDown={(e) => {
        e.preventDefault();
        const y0 = e.clientY,
          h0 = max && room ? room : h;
        setMax(false);
        const move = (ev: PointerEvent) =>
          setH(Math.max(H_MIN, Math.min(window.innerHeight - 140, h0 + y0 - ev.clientY)));
        const up = () => {
          removeEventListener("pointermove", move);
          removeEventListener("pointerup", up);
          setH((v) => {
            localStorage.setItem("term-h", String(v));
            return v;
          });
        };
        addEventListener("pointermove", move);
        addEventListener("pointerup", up);
      }}
      onDoubleClick={() => {
        setMax(false);
        setH(H_OR);
        localStorage.setItem("term-h", String(H_OR));
      }}
    />
  );
}
