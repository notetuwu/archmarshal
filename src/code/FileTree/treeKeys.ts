// The tree's keys: the arrows, Home and End walk it, Right and Left open and close folders, Enter and Space open,
// F2 renames, Delete deletes, and Ctrl+X, Ctrl+C and Ctrl+V cut, copy and paste.
import type { RefObject } from "react";
import type { TreeEntry } from "../../../shared/code";
import { dirName } from "../files";
import { rowEl } from "./helpers";
import { showRow } from "./useSticky";
import type { Tree } from "./useTree";
import type { Making } from "./types";

/** Something cut or copied with the keyboard or the menu, waiting to be pasted. */
export type Clip = { path: string; dir: boolean; cut: boolean };

export function treeKeys({
  box,
  tree,
  entries,
  sel,
  setSel,
  naming,
  setNaming,
  making,
  clip,
  setClip,
  paste,
  act,
  remove,
}: {
  box: RefObject<HTMLDivElement | null>;
  tree: Tree;
  entries: TreeEntry[];
  sel: string;
  setSel: (path: string) => void;
  naming: string;
  setNaming: (path: string) => void;
  making: Making | null;
  clip: Clip | null;
  setClip: (c: Clip | null) => void;
  paste: (near: TreeEntry | null | undefined) => void;
  act: (e: TreeEntry, pin: boolean) => void;
  remove: (e: TreeEntry) => void;
}) {
  const { expanded } = tree;
  return (ev: React.KeyboardEvent) => {
    if (naming || making || ev.target !== box.current) return;
    const i = entries.findIndex((e) => e.path === sel),
      e = entries[i];
    const to = (k: number) => {
      const n = entries[Math.max(0, Math.min(entries.length - 1, k))];
      if (n) {
        setSel(n.path);
        requestAnimationFrame(() => showRow(rowEl(box, n.path)));
      }
    };
    const k = ev.key;
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey) {
      const c = k.toLowerCase();
      if ((c === "x" || c === "c") && e) setClip({ path: e.path, dir: e.dir, cut: c === "x" });
      else if (c === "v" && clip) paste(e);
      else return;
      ev.preventDefault();
      return;
    }
    if (k === "Escape" && clip) {
      setClip(null);
      ev.preventDefault();
      return;
    }
    if (k === "ArrowDown") to(i + 1);
    else if (k === "ArrowUp") to(i < 0 ? 0 : i - 1);
    else if (k === "Home") to(0);
    else if (k === "End") to(entries.length - 1);
    else if (k === "ArrowRight" && e) {
      if (e.dir && !expanded.has(e.path)) tree.toggle(e.path, true);
      else if (e.dir) to(i + 1);
    } else if (k === "ArrowLeft" && e) {
      if (e.dir && expanded.has(e.path)) tree.toggle(e.path, false);
      else {
        const up = dirName(e.path);
        if (up) to(entries.findIndex((x) => x.path === up));
      }
    } else if (k === "Enter" && e) act(e, true);
    else if (k === " " && e) act(e, false);
    else if (k === "F2" && e) setNaming(e.path);
    else if (k === "Delete" && e) remove(e);
    else return;
    ev.preventDefault();
  };
}
