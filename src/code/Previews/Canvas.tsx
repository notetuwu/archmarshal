// A picture on the checkerboard in code mode's previews: the picture itself, moved and zoomed by useCanvasView, with
// its tools below.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCanvasView } from "./useCanvasView";
import { CanvasTools } from "./CanvasTools";

/** A picture on the checkerboard: made to fit at first; the wheel zooms in and out at the pointer (smoothly, a touchpad's
 *  pinch too), dragging moves it about, a double click goes between fitting and its real size; and it can be put on a
 *  light or a dark ground. */
export function Canvas({
  src,
  alt,
  onSize,
  onError,
  ground,
}: {
  src: string;
  alt: string;
  onSize?: (w: number, h: number) => void;
  onError?: () => void;
  /** Offer the light/dark ground switch (for pictures that may be see-through). */ ground?: boolean;
}) {
  const { t } = useTranslation("code");
  const { box, view, setView, size, setSize, now, dragging, zoomTo, step, down, move, up, twice, keys, w, h, canMove } =
    useCanvasView();
  const [back, setBack] = useState<"" | "light" | "dark">("");
  return (
    <div className={`cs-canvas${back ? ` ${back}` : ""}`} tabIndex={0} onKeyDown={keys}>
      <div
        className={`cs-canvas-in${dragging ? " dragging" : canMove ? " movable" : ""}`}
        ref={box}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={twice}
        title={t("previews.canvasTip")}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={
            size
              ? {
                  width: w,
                  height: h,
                  transform: `translate(${Math.round(now.x)}px, ${Math.round(now.y)}px)`,
                  imageRendering: now.z >= 3 ? "pixelated" : undefined,
                }
              : { visibility: "hidden" }
          }
          onLoad={(e) => {
            const iw = e.currentTarget.naturalWidth || 300,
              ih = e.currentTarget.naturalHeight || 150;
            setSize({ w: iw, h: ih });
            onSize?.(iw, ih);
          }}
          onError={onError}
        />
      </div>
      <CanvasTools
        ground={ground}
        back={back}
        setBack={setBack}
        view={view}
        setView={setView}
        zoom={now.z}
        zoomTo={zoomTo}
        step={step}
      />
    </div>
  );
}
