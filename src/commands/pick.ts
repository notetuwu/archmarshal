// A list to pick one from, in the palette's box (references, several definitions, Go to a file).
import type { ReactNode } from "react";

export interface PickItem {
  label: string;
  /** A quieter part at the right (where it is). */ description?: string;
  /** Words, not code: not in monospace. */ plain?: boolean;
  /** An icon before the label; a word after it ("recently opened"); what the item stands for (a file's path). */
  icon?: ReactNode;
  note?: string;
  value?: string;
  /** What it's listed under: a line over the first of them. */ group?: string;
}
/** `find`: the list for what's typed, made by the asker (Go to a file's fuzzy match), instead of the palette's own. */
type PickReq = {
  placeholder: string;
  items: PickItem[];
  resolve: (it: PickItem | null) => void;
  find?: (query: string) => PickItem[];
};
let pickShow: ((r: PickReq) => void) | null = null,
  pickAgain: (() => void) | null = null;
export function onPick(f: (r: PickReq) => void, again?: () => void) {
  pickShow = f;
  pickAgain = again ?? null;
}
/** Shows the items to pick one; null when the person went away without picking. */
export function pick(
  placeholder: string,
  items: PickItem[],
  find?: (query: string) => PickItem[],
): Promise<PickItem | null> {
  return new Promise((resolve) => (pickShow ? pickShow({ placeholder, items, resolve, find }) : resolve(null)));
}
/** What `find` gives has changed (more files were found): the open list is made again. */
export function repick() {
  pickAgain?.();
}
