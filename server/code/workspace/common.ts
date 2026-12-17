// What the folder's parts share: limits, the folders that are only fetched or built, answers that aren't 200, and
// small helpers for paths and file errors.
import fs from "node:fs";
import path from "node:path";

export type Reply = (status: number, body: unknown) => void;
export type Mark = "M" | "A" | "D";

export const WIN = process.platform === "win32";
/** A listing is cut here; a text file past MAX_TEXT isn't sent (`tooBig`). */
export const MAX_ENTRIES = 2000,
  MAX_TEXT = 2 * 1024 * 1024,
  MAX_GIT_OUT = 48e6;
/** Folders that hold what was fetched or built, not the project: shown dimmed, and what happens in them isn't told. */
export const HEAVY = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".svelte-kit",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  ".cache",
  ".turbo",
  ".parcel-cache",
  ".gradle",
  ".pytest_cache",
  ".mypy_cache",
  ".tox",
  "bower_components",
  ".hg",
  ".svn",
]);
/** The file a save is written to first (then renamed over the real one): never told about by the watcher. */
export const TEMP = /\.am-[0-9a-f]{8}\.tmp$/;
export const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** An answer that isn't 200: `status`, the words, and what else goes with them. */
export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public more: object = {},
  ) {
    super(message);
  }
}

export const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
export const lstat = (p: string) => {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
};
export const slashes = (p: string) => p.split(path.sep).join("/");
/** One spelling for a folder or a path, where the computer doesn't tell capitals apart. */
export const fold = (p: string) => (WIN ? p.toLowerCase() : p);
export const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** What went wrong with a file, in plain words. */
export function plain(e: any): { status: number; error: string } {
  switch (e?.code) {
    case "ENOENT":
      return { status: 404, error: "That isn't there (anymore)." };
    case "EPERM":
    case "EACCES":
      return { status: 400, error: "That can't be done here (no permission, or another program has it open)." };
    case "EBUSY":
      return { status: 400, error: "Another program is using it." };
    case "ENOTDIR":
    case "EEXIST":
      return { status: 400, error: "Something else with that name is in the way." };
    case "EISDIR":
      return { status: 400, error: "That's a folder, not a file." };
    case "ENOTEMPTY":
      return { status: 400, error: "That folder isn't empty." };
    case "ENOSPC":
      return { status: 400, error: "The disk is full." };
    default:
      return { status: 500, error: String(e?.message || e) };
  }
}
