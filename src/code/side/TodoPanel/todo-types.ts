// The To-dos tab's types: an item found, what the server sends, the rows of the list, what's ignored, the menu.
import type { Kind as TodoKind } from "../todo-scan";

export type Kind = TodoKind | "error" | "warning" | "info";
export interface Item {
  /** The file, as the view names it. */
  path: string;
  line: number;
  col: number;
  endCol: number;
  kind: Kind;
  text: string;
  /** The line as it was read (a box is only ticked on disk while the line still is this). */
  src?: string;
}
/** What the server found in one folder. */
export interface Found {
  files: { path: string; lines: [number, string][] }[];
  known: string[];
  scanned: number;
  more: boolean;
}
export interface Disk {
  byPath: Map<string, Item[]>;
  known: Set<string>;
  scanned: number;
  more: boolean;
}

/** A row of the list, as drawn and as the arrow keys go through them. */
export type Row =
  | { t: "sec"; id: string; name: string; n: number; open: boolean }
  | { t: "dir"; id: string; depth: number; name: string; title: string; path: string; n: number; open: boolean }
  | { t: "file"; id: string; depth: number; path: string; n: number; open: boolean }
  | { t: "kind"; id: string; depth: number; kind: Kind; n: number; open: boolean }
  | { t: "item"; id: string; depth: number; item: Item; where: boolean };

/** A folder or file left out (as the view names it; a folder's path has no "/" at its end). */
export interface Ignored {
  path: string;
  dir: boolean;
}
/** What a right click (or the menu key) was on. */
export interface Menu {
  x: number;
  y: number;
  path: string;
  dir: boolean;
  item?: Item;
  keys: boolean;
}

export interface Dir {
  name: string;
  id: string;
  dirs: Map<string, Dir>;
  files: { path: string; items: Item[] }[];
  n: number;
}
