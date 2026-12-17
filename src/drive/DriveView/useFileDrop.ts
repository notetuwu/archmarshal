// Files dragged from the computer onto Drive: the veil while they're over it, and the drop uploading them.
import { useEffect, useRef, useState, type RefObject } from "react";

/** Whether files are being dragged over Drive now; dropped, they go to `uploadInto`. `mayDrop` says whether the
 *  folder on screen takes uploads; `hidden`: Drive is out of sight, and takes nothing. */
export function useFileDrop(
  hidden: boolean,
  mayDrop: RefObject<boolean>,
  uploadInto: (files: FileList | File[]) => Promise<void>,
) {
  const [dragging, setDragging] = useState(false);
  const drags = useRef(0);
  // Files dropped on Drive go into the folder on screen (not while it's out of sight).
  useEffect(() => {
    if (hidden) return;
    const has = (e: DragEvent) => mayDrop.current && Array.from(e.dataTransfer?.types || []).includes("Files");
    const enter = (e: DragEvent) => {
      if (has(e)) {
        drags.current++;
        setDragging(true);
      }
    };
    const leave = () => {
      drags.current = Math.max(0, drags.current - 1);
      if (!drags.current) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (has(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      drags.current = 0;
      setDragging(false);
      if (e.dataTransfer?.files.length) void uploadInto(e.dataTransfer.files);
    };
    addEventListener("dragenter", enter);
    addEventListener("dragleave", leave);
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragleave", leave);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, [uploadInto, hidden]);
  return dragging;
}
