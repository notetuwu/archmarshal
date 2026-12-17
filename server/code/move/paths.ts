// Staying inside the folder a request names (as workspace.ts does), links and junctions included.
import fs from "node:fs";
import path from "node:path";
import { Bad, isDir, lstat, slashes, WIN, within } from "./common";

export function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  if (!isDir(root)) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

/** A path in the folder: where it is on disk, and as the page names it. Refused: "..", a path that ends up outside,
 *  names Windows would read as something else, and a path that leaves the folder through a link or junction.
 *  `link`: the last part may itself be a link (it's moved or copied as a link, not followed). */
export function at(
  root: string,
  raw: unknown,
  opts: { top?: boolean; link?: boolean } = {},
): { full: string; rel: string } {
  const out = () => new Bad(400, "That path is outside the folder.");
  if (typeof raw !== "string" || raw.includes("\0")) throw new Bad(400, "Say which path.");
  if (raw.split(/[\\/]+/).includes("..")) throw out();
  const full = path.resolve(root, raw || ".");
  if (!within(root, full)) throw out();
  const rel = slashes(path.relative(root, full));
  if (!rel && !opts.top) throw new Bad(400, "Say which path in the folder.");
  if (WIN && rel.split("/").some((s) => /[<>:"|?*\u0000-\u001f]/.test(s) || /[. ]$/.test(s)))
    throw new Bad(400, "That name can't be used on this computer.");
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  let probe = opts.link && rel ? path.dirname(full) : full;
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

/** A folder in the root that is there (""): the root itself. */
export function folderAt(root: string, raw: unknown) {
  const d = at(root, typeof raw === "string" ? raw : "", { top: true });
  if (!isDir(d.full)) throw new Bad(404, "That folder isn't there (anymore).");
  return d;
}
/** One name (no folders in it), as text. */
export function nameOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw || raw.length > 255 || /[\\/\0]/.test(raw) || raw === "." || raw === "..")
    throw new Bad(400, "That name can't be used.");
  return raw;
}
