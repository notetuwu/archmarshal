// What the layout of code mode's open files is made of: tabs, panes, splits, the whole space, and what's known of a file.
/** An open file's tab. `preview`: only being looked at (the next look takes its place); `diff`: showing what changed;
 *  `at`: not the file itself but how a commit left it (read-only, shown against how it was before; `path` is then a
 *  made-up key, and `at.file` the file); `side`: with what the text makes shown beside it (an SVG's picture, Markdown
 *  as it reads; unset: as is usual for the kind of file); `web`: not a file but the folder's pages as a browser would
 *  show them, at `web.path` (`path` is then a made-up key), or with `site` a browser tab at any address ("": none yet); `ro`: read only (a file in a folder of its own, made when
 *  a step named one: not the folder's to keep). */
export interface Tab {
  path: string;
  preview?: boolean;
  diff?: boolean;
  side?: boolean;
  ro?: boolean;
  at?: { rev: string; short: string; file: string; subject?: string };
  web?: { path: string; site?: boolean };
}
export interface Group {
  kind: "pane";
  id: string;
  tabs: Tab[];
  active: string | null;
}
/** `sizes`: each child's share (they're weights: only their proportions count). */
export interface Split {
  kind: "split";
  id: string;
  dir: "row" | "column";
  kids: Node[];
  sizes: number[];
}
export type Node = Group | Split;
/** `focus`: the pane the person was in last (where files open). */
export interface Space {
  root: Node | null;
  focus: string;
}
/** What's known of an open file. Its text is in the editor. */
export interface Doc {
  /** "image": a picture, shown as one; "web": a preview of the folder's pages (nothing is read for it). */
  state: "loading" | "ready" | "error" | "binary" | "big" | "image" | "web";
  /** A number that is new whenever the text in the editor changed (what's shown beside it is made again). */
  rev?: number;
  /** A picture's width and height, once it has loaded. */
  dims?: { w: number; h: number };
  error?: string;
  mtime: number;
  size: number;
  lang: string;
  dirty: boolean;
  saving?: boolean;
  readOnly?: boolean;
  /** What it's compared with for "Changes": as git last committed it, when it differs (or, for a commit's file, as it was before). */
  head?: string;
  /** It changed on disk while there are changes here that aren't saved: what's on disk now. */
  stale?: { text: string; mtime: number; head?: string };
  /** Saving found it changed on disk. */
  conflict?: boolean;
  /** It was deleted on disk. */
  gone?: boolean;
}
export type Edge = "left" | "right" | "up" | "down";
/** Where a tab is moved to: into a pane (at a place among its tabs), or to a pane of its own at an edge of one
 *  (`of: ""`: at that edge of the whole editor area). */
export type Target = { group: string; index?: number } | { edge: Edge; of: string };
