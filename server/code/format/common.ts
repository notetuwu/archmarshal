// What formatting's parts share: what the page is told, the limits, the error with a status, and staying inside the
// folder a request names.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../../store";

export type Reply = (status: number, body: unknown) => void;
/** What the page is told of the Prettiers there are. */
export interface FormatInfo {
  /** npm can be run (the download can be installed). */
  npm: boolean;
  download: { ready: boolean; version?: string; installing?: boolean; error?: string; size: number };
  /** The folder's own (for `root`, when asked with one): its version, or null for none. */
  own?: string | null;
  /** The folders formatted in lately, and their own Prettier's version (null: none, the download is used). */
  folders: { root: string; own: string | null }[];
}

export const WIN = process.platform === "win32";
export const DIR = path.join(DATA, "prettier");
/** How long one file may take (the first in a while starts Prettier and its plugins too). */
export const LIMIT_MS = 15_000;
/** A Prettier left with nothing to do is ended after this long. */
export const IDLE_MS = 180_000;
/** Larger texts aren't formatted (the editor opens files up to 2 MB). */
export const MAX_TEXT = 4 * 1024 * 1024;

export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---- Staying inside the folder (as server/code/workspace/ does) ----
export const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
export const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
export const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};
export function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  if (!isDir(root)) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}
/** A file in the folder, on disk: refused when it leaves the folder (by "..", or through a link or junction). */
export function fileIn(root: string, raw: unknown): string {
  const out = () => new Bad(400, "That path is outside the folder.");
  if (typeof raw !== "string" || !raw || raw.includes("\0")) throw new Bad(400, "Say which file.");
  if (raw.split(/[\\/]+/).includes("..")) throw out();
  const full = path.resolve(root, raw);
  if (full === root || !within(root, full)) throw out();
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  for (let probe = full; ; probe = path.dirname(probe)) {
    let there: string | null = null;
    try {
      fs.lstatSync(probe);
      there = fs.realpathSync(probe);
    } catch (e) {
      if ((e as { code?: string }).code !== "ENOENT") throw out();
    }
    if (there != null) {
      if (!within(real, there)) throw out();
      break;
    }
    if (path.dirname(probe) === probe || !within(root, path.dirname(probe))) break;
  }
  return full;
}
