// The line between two terminals side by side in the drawer: dragged to share the room otherwise (kept), double-clicked
// for halves.
import { useTranslation } from "react-i18next";
import type { Dispatch, RefObject, SetStateAction } from "react";

export function Divider({
  ratio,
  setRatio,
  body,
}: {
  /** The left one's share of the width. */ ratio: number;
  setRatio: Dispatch<SetStateAction<number>>;
  body: RefObject<HTMLDivElement | null>;
}) {
  const { t: tr } = useTranslation("projects");
  return (
    <div
      className="term-divider"
      style={{ left: `calc(${ratio * 100}% - 3px)` }}
      role="separator"
      aria-orientation="vertical"
      title={tr("drawer.resizeSplitTip")}
      onPointerDown={(e) => {
        e.preventDefault();
        const box = body.current!.getBoundingClientRect();
        const move = (ev: PointerEvent) =>
          setRatio(Math.max(0.15, Math.min(0.85, (ev.clientX - box.left) / box.width)));
        const up = () => {
          removeEventListener("pointermove", move);
          removeEventListener("pointerup", up);
          setRatio((v) => {
            localStorage.setItem("term-split", String(v));
            return v;
          });
        };
        addEventListener("pointermove", move);
        addEventListener("pointerup", up);
      }}
      onDoubleClick={() => {
        setRatio(0.5);
        localStorage.setItem("term-split", "0.5");
      }}
    />
  );
}
