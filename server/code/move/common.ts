// What moving's parts share: the limits, the error with a status (and more for the page), small file helpers, and
// what went wrong with a file in plain words.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type Reply = (status: number, body: unknown) => void;

export const WIN = process.platform === "win32";
/** One dropped file is at most this big, one request carries at most this many; a copy is at most this much. */
export const MAX_FILE = 25 * 1024 * 1024,
  MAX_FILES = 500,
  MAX_COPY_ENTRIES = 20000,
  MAX_COPY_BYTES = 2 * 1024 * 1024 * 1024;
/** How long something that was replaced is kept (the toast with Undo is long gone by then). */
export const HOLD_MS = 30 * 60 * 1000;
export const HELD = path.join(os.tmpdir(), "archmarshal-held");

export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public more: object = {},
  ) {
    super(message);
  }
}

export const lstat = (p: string) => {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
};
export const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
export const slashes = (p: string) => p.split(path.sep).join("/");
export const fold = (p: string) => (WIN ? p.toLowerCase() : p);
export const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** What went wrong with a file, in plain words. */
export function plain(e: any): Bad {
  if (e instanceof Bad) return e;
  switch (e?.code) {
    case "ENOENT":
      return new Bad(404, "That isn't there (anymore).");
    case "EPERM":
    case "EACCES":
      return new Bad(400, "That can't be done here (no permission, or another program has it open).");
    case "EBUSY":
      return new Bad(400, "Another program is using it.");
    case "ENOTDIR":
    case "EEXIST":
    case "ERR_FS_CP_EEXIST":
      return new Bad(400, "Something else with that name is in the way.");
    case "EISDIR":
      return new Bad(400, "That's a folder, not a file.");
    case "ENOTEMPTY":
      return new Bad(400, "That folder isn't empty.");
    case "ENOSPC":
      return new Bad(400, "The disk is full.");
    case "ENAMETOOLONG":
      return new Bad(400, "That name is too long.");
    default:
      return new Bad(500, String(e?.message || e));
  }
}
