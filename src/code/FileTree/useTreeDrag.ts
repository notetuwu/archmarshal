// Dragging in the tree: a row onto a folder (or onto the empty part: the top folder) moves it there, with Ctrl held
// copies it; files from the computer's file manager are copied in. A closed folder opens once the pointer rests on
// it, and near the top or bottom the tree scrolls.
import { useEffect, useRef, useState, type RefObject } from "react";
import { dirName } from "../files";
import { DRAG, LEFT, setDragged, treeDragged } from "./drag-state";
import { grab } from "./drop-files";
import { homeAt, under } from "./helpers";
import type { Tree } from "./useTree";
import type { Hands } from "./types";

export function useTreeDrag({
  root,
  tree,
  box,
  hands,
  place,
  bringIn,
}: {
  root: string;
  tree: Tree;
  box: RefObject<HTMLDivElement | null>;
  hands: RefObject<Hands>;
  place: (item: { path: string; dir: boolean; root?: string }, dir: string, copy: boolean) => Promise<void>;
  bringIn: (got: ReturnType<typeof grab>, dir: string) => Promise<void>;
}) {
  /** The folder a drop would go into ("": the top one), while something that can go there is dragged over the tree. */
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState("");
  const spring = useRef({ dir: "", timer: 0 }),
    glide = useRef({ by: 0, frame: 0, el: null as HTMLElement | null });
  const stopDrag = () => {
    setOver(null);
    clearTimeout(spring.current.timer);
    spring.current.dir = "";
    glide.current.by = 0;
    cancelAnimationFrame(glide.current.frame);
    glide.current.frame = 0;
  };
  const dragOver = (ev: React.DragEvent) => {
    const own = ev.dataTransfer.types.includes(DRAG),
      files = !own && ev.dataTransfer.types.includes("Files");
    if (!own && !files) return; // (an editor tab, text: not the tree's)
    ev.preventDefault();
    ev.stopPropagation();
    const dir = homeAt(ev),
      copy = files || ev.ctrlKey;
    // (Something of another folder's tree, as of a project's other folder, can go anywhere here.)
    const d = treeDragged(),
      here = own && d && d.root === root ? d : null;
    const ok = !here || (!(here.dir && under(dir, here.path)) && (copy || dir !== dirName(here.path)));
    ev.dataTransfer.dropEffect = !ok ? "none" : copy ? "copy" : "move";
    const want = ok ? dir : null;
    if (want !== over) setOver(want);
    // A closed folder opens once the pointer has rested on it.
    const row = (ev.target as HTMLElement).closest?.<HTMLElement>("[data-path]"),
      s = spring.current;
    const closed =
      row && row.getAttribute("aria-expanded") === "false" && !(here?.dir && under(row.dataset.path!, here.path))
        ? row.dataset.path!
        : "";
    if (closed !== s.dir) {
      clearTimeout(s.timer);
      s.dir = closed;
      if (closed)
        s.timer = window.setTimeout(() => {
          s.dir = "";
          tree.toggle(closed, true);
        }, 650);
    }
    // Near the top or the bottom of what scrolls, it scrolls (faster the nearer).
    let el: HTMLElement | null = box.current;
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)))
      el = el.parentElement;
    const g = glide.current,
      r = el?.getBoundingClientRect(),
      edge = 30;
    g.el = el;
    g.by = !r
      ? 0
      : ev.clientY < r.top + edge
        ? -(2 + (r.top + edge - ev.clientY) / 6)
        : ev.clientY > r.bottom - edge
          ? 2 + (ev.clientY - (r.bottom - edge)) / 6
          : 0;
    if (g.by && !g.frame) {
      let last = performance.now();
      const step = (now: number) => {
        g.frame = 0;
        if (!g.by || !g.el) return;
        g.el.scrollTop += (g.by * Math.min(50, now - last)) / 16;
        last = now;
        g.frame = requestAnimationFrame(step);
      };
      g.frame = requestAnimationFrame(step);
    }
  };
  const drop = (ev: React.DragEvent) => {
    const own = ev.dataTransfer.types.includes(DRAG),
      files = !own && ev.dataTransfer.types.includes("Files");
    if (!own && !files) return;
    ev.preventDefault();
    ev.stopPropagation();
    const dir = homeAt(ev);
    stopDrag();
    if (files) {
      bringIn(grab(ev.dataTransfer), dir);
      return;
    }
    const item = treeDragged();
    setDragged(null);
    setDragging("");
    if (!item) return;
    place(item, dir, ev.ctrlKey);
  };
  // Something of this folder went to another one (or came back from it): it's taken out here, or the folder it came
  // back into is read again.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ root: string; path: string; dir: boolean; back?: boolean }>).detail;
      if (!d || d.root !== root) return;
      if (d.back) {
        void tree.load(d.path, true);
        return;
      }
      hands.current.onDeleted(d.path);
      tree.changed(d.path, "remove", d.dir);
      void tree.load(dirName(d.path), true);
    };
    window.addEventListener(LEFT, on);
    return () => window.removeEventListener(LEFT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);
  // A drag that ended without telling (its row went away meanwhile): the pointer moving freely again says it's over.
  useEffect(() => {
    if (!dragging) return;
    const end = () => {
      setDragged(null);
      setDragging("");
      stopDrag();
    };
    document.addEventListener("mousemove", end);
    return () => document.removeEventListener("mousemove", end);
  }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      clearTimeout(spring.current.timer);
      cancelAnimationFrame(glide.current.frame);
    },
    [],
  );
  return { over, dragging, setDragging, stopDrag, dragOver, drop };
}
