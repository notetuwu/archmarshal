// A room's picture, in the office's pixel style or the glowing one, and how wide words are in the page's font.
import { memo, useId, useMemo } from "react";
import { pixelRoom } from "../office-pixel";
import { roomSvg, type RoomLook, type Seat } from "../office-art";

/** How wide words are in the page's font, in bold. */
let pen: CanvasRenderingContext2D | null = null;
export function textWidth(words: string, size: number): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return words.length * size * 0.6;
  pen.font = `700 ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(words).width;
}

/** A room's picture. The same picture isn't put in the page again, so what moves in it goes on. */
export const Room = memo(function Room({
  look,
  seats,
  width,
  size = 1,
  neon,
  px,
  cell,
}: {
  look: RoomLook & { short?: string };
  seats: Seat[];
  width: number;
  size?: number;
  neon: boolean;
  /** Its width on the screen, and the pixel art's cell (cellFor). */ px: number;
  cell: number;
}) {
  const ids = `of${useId().replace(/[^\w-]/g, "")}`;
  const svg = neon
    ? roomSvg(look, seats, width, size, ids, textWidth)
    : pixelRoom(look, seats, Math.floor(px / cell), cell);
  return useMemo(
    () => <div className="of-frame" role="group" aria-label={look.name} dangerouslySetInnerHTML={{ __html: svg }} />,
    [svg, look.name],
  );
});
