// What the file list keeps between visits (in localStorage: grid or list, grouping, column widths, the viewer beside
// the list and its width), its fixed values, and the drag that makes a column or the viewer wider.
/** The kinds of file that open in a viewer (the rest only download). */
export const VIEWABLE = new Set(["image", "video", "pdf", "text"]);
/** The colour a folder wears when it has no colour of its own (--dv-folder's dark value); the picker starts there. */
export const FOLDER_DEFAULT = "#e3b341";
export type Cols = { date: number; type: number; size: number };
export const COLS: Cols = { date: 160, type: 170, size: 90 };
export const kept = <T>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
};

/** A setter that also keeps the value under `key`. */
export const keep =
  <T>(key: string, set: (v: T) => void) =>
  (v: T) => {
    set(v);
    localStorage.setItem(key, JSON.stringify(v));
  };

// Dragging: a column's left edge (it gets wider to the left), and the divider before the viewer beside the list.
export const dragWidth = (
  start: number,
  from: number,
  set: (w: number) => void,
  done: (w: number) => void,
  min: number,
  max: number,
  flip = 1,
) => {
  let w = start;
  const move = (e: PointerEvent) => {
    w = Math.max(min, Math.min(max, start + (from - e.clientX) * flip));
    set(w);
  };
  const stop = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", stop);
    document.body.classList.remove("dv-resizing");
    done(w);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", stop);
  document.body.classList.add("dv-resizing");
};
