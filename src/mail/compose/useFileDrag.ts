// Files dragged over the compose window: whether pictures are among them (they can go into the text) or other files
// only, and the window's handlers that attach what's dropped.
import { type DragEvent, useRef, useState } from "react";

export function useFileDrag(attach: (list: Iterable<File>) => void) {
  /** Files being dragged over the window: pictures among them (they can go into the text) or other files only. */
  const [over, setOver] = useState<"" | "files" | "images">("");
  const depth = useRef(0);
  const handlers = {
    onDragEnter: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      depth.current++;
      setOver(
        [...e.dataTransfer.items].some((i) => i.kind === "file" && /^image\/(png|jpeg|gif|webp)$/.test(i.type))
          ? "images"
          : "files",
      );
    },
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes("Files")) e.preventDefault();
    },
    onDragLeave: () => {
      if (--depth.current <= 0) {
        depth.current = 0;
        setOver("");
      }
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      depth.current = 0;
      setOver("");
      attach(e.dataTransfer.files);
    },
  };
  /** Dropped where pictures go into the text. */
  const dropped = () => {
    depth.current = 0;
    setOver("");
  };
  return { over, handlers, dropped };
}
