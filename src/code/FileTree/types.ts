// The types the file tree's parts share: a listing, a row of the tree, what the tree is given, and its handlers.
import type { TreeEntry } from "../../../shared/code";
import type { Tree } from "./useTree";

export type GitMark = "M" | "A" | "D";
export interface TreeDir {
  entries?: TreeEntry[];
  loading?: boolean;
  error?: string;
  /** The listing was cut (a folder with thousands of entries). */ more?: boolean;
}
export type Taken = "replace" | "both";

export interface FileTreeProps {
  root: string;
  tree: Tree;
  /** The file open in the editor, and the one the harness is at (with what it's doing there). */
  active: string | null;
  live?: { path: string; label: string } | null;
  /** Each changed path's state in git, and each folder with something changed in it. */
  git: Map<string, GitMark>;
  gitDirs: Map<string, GitMark>;
  /** `pin`: to stay (a double-click, Enter); else it's a look that the next look replaces. */
  onOpen: (path: string, o: { pin: boolean; diff?: boolean }) => void;
  onRenamed: (from: string, to: string) => void;
  onDeleted: (path: string) => void;
  onError: (message: string) => void;
  /** Whether a file is kept from the model (a project's patterns): it has a small lock. */
  locked?: (path: string) => boolean;
}
export type Row =
  | { e: TreeEntry; depth: number }
  | { make: "file" | "folder"; dir: string; depth: number }
  | { note: "loading" | "empty" | "error" | "more"; text?: string; dir: string; depth: number };

/** Something new being named in a folder. */
export type Making = { kind: "file" | "folder"; dir: string };
/** What the tree tells the code view, kept current (what's told after a wait goes to the newest handlers). */
export type Hands = Pick<FileTreeProps, "onRenamed" | "onDeleted" | "onError">;
