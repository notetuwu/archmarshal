// Staying inside the folder a request names (as server/code/workspace/ does), and small file helpers.
import fs from "node:fs";
import path from "node:path";
import { Bad, WIN } from "./common";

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
export const fold = (p: string) => (WIN ? p.toLowerCase() : p);
export const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** The folder a request is about: an absolute path to one that exists. */
export function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  if (!isDir(root)) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

/** A file in the folder: where it is on disk, and as the page names it. Refused: "..", a path that ends up outside,
 *  names Windows would read as something else, and a path that leaves the folder through a link or junction. */
export function at(root: string, raw: unknown): { full: string; rel: string } {
  const out = () => new Bad(400, "That path is outside the folder.");
  if (typeof raw !== "string" || raw.includes("\0")) throw new Bad(400, "Say which path.");
  if (raw.split(/[\\/]+/).includes("..")) throw out();
  const full = path.resolve(root, raw || ".");
  if (!within(root, full)) throw out();
  const rel = slashes(path.relative(root, full));
  if (!rel) throw new Bad(400, "Say which path in the folder.");
  if (WIN && rel.split("/").some((s) => /[<>:"|?*\u0000-\u001f]/.test(s) || /[. ]$/.test(s)))
    throw new Bad(400, "That name can't be used on this computer.");
  // Through links: the deepest part that exists, as it really is, must be in the folder as it really is.
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  let probe = full;
  for (;;) {
    if (lstat(probe)) {
      let there: string;
      try {
        there = fs.realpathSync(probe);
      } catch {
        throw out();
      } // a link to nowhere
      if (!within(real, there)) throw out();
      break;
    }
    const up = path.dirname(probe);
    if (up === probe || !within(root, up)) break;
    probe = up;
  }
  return { full, rel };
}
