// Which Prettier formats a file: the folder's own (found as Node finds a package) or the downloaded one; the
// .prettierignore that counts; and the folders formatted in lately.
import fs from "node:fs";
import path from "node:path";
import { DIR, isFile, within } from "./common";

// ---- Which Prettier ----
export const versionOf = (pkg: string): string | null => {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version || "") || null;
  } catch {
    return null;
  }
};
/** The folder's own Prettier: in a node_modules beside the file or in one of the folders above it (as Node finds a
 *  package), the package's folder. */
export function ownFrom(dir: string): string | null {
  for (let d = dir; ; d = path.dirname(d)) {
    const pkg = path.join(d, "node_modules", "prettier");
    if (isFile(path.join(pkg, "package.json"))) return pkg;
    if (path.dirname(d) === d) return null;
  }
}
export const downloaded = () => {
  const pkg = path.join(DIR, "node_modules", "prettier");
  return isFile(path.join(pkg, "package.json")) ? pkg : null;
};
/** The .prettierignore that counts for a file: the nearest one above it, inside the folder. */
export function ignoreFor(root: string, file: string): string | undefined {
  for (let d = path.dirname(file); within(root, d); d = path.dirname(d)) {
    const p = path.join(d, ".prettierignore");
    if (isFile(p)) return p;
    if (d === root || path.dirname(d) === d) break;
  }
  return undefined;
}
/** The folders formatted in lately (for Settings to say whose Prettier is used): where a folder's own Prettier is, or
 *  the folder itself when it has none. */
export const recent: string[] = [];
export const noteRoot = (root: string) => {
  const i = recent.indexOf(root);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(root);
  recent.length = Math.min(recent.length, 5);
};
