// A small picture of an image file in the folder (png, jpg, gif, webp, svg…), for a step's card when a step wrote one.
// It is only ever an <img> on the file's bytes, so an SVG's scripts don't run. Shows nothing if the file can't be drawn.
import { useState } from "react";
import { rawUrl } from "./files";

export const canThumb = (path: string) => /\.(png|jpe?g|gif|webp|ico|bmp|avif|svg)$/i.test(path);

export function FileThumb({
  root,
  path,
  v,
  onClick,
}: {
  root: string;
  /** Relative to the folder. */ path: string;
  /** A number that changes when the file does (it's fetched again). */ v?: number;
  onClick?: () => void;
}) {
  const [bad, setBad] = useState(false);
  if (bad || !canThumb(path)) return null;
  const img = (
    <img src={rawUrl(root, path, v)} alt={path} loading="lazy" draggable={false} onError={() => setBad(true)} />
  );
  return onClick ? (
    <button type="button" className="cs-thumb" title={path} onClick={onClick}>
      {img}
    </button>
  ) : (
    <span className="cs-thumb" title={path}>
      {img}
    </span>
  );
}
