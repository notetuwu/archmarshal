// Small helpers of the file tree: whether a path is in a folder, a path's state in git, where something new goes,
// and the row of a path on the page.
import type { RefObject } from "react";
import type { TreeEntry } from "../../../shared/code";
import { dirName, parentsOf } from "../files";
import type { GitMark } from "./types";

export const under = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);

/** A path's state in git: its own, or "new" when a folder above it is new as a whole. */
export const markOf = (e: TreeEntry, git: Map<string, GitMark>, gitDirs: Map<string, GitMark>): GitMark | undefined =>
  git.get(e.path) ||
  (e.dir ? gitDirs.get(e.path) : undefined) ||
  (parentsOf(e.path).some((u) => git.get(u) === "A") ? "A" : undefined) ||
  (git.size || gitDirs.size ? undefined : e.git);

/** Where something new goes: into the folder the keyboard is on, or beside the file it's on. */
export const homeOf = (e: TreeEntry | null | undefined) => (e ? (e.dir ? e.path : dirName(e.path)) : "");

/** The folder under the pointer: a folder's own row, the folder a file's row is in, or the top one beside the rows. */
export const homeAt = (ev: React.DragEvent) =>
  (ev.target as HTMLElement).closest?.<HTMLElement>("[data-home]")?.dataset.home ?? "";

/** A path's row in the tree. */
export const rowEl = (box: RefObject<HTMLDivElement | null>, path: string) =>
  box.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);

/** A row inside the folder a drop would go into is tinted with it. */
export const inDrop = (over: string | null, path: string) => (over && under(path, over) ? " drop-in" : "");
