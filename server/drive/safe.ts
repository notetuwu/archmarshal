// Keeping every path the browser sends inside a drive (Drive, server/drive/routes.ts). Nothing else touches the disk with a browser path.
//
// What is refused: `..` and `.` segments (in any encoding — the path is decoded again and again until it stops
// changing), absolute paths and drive letters, backslashes as separators (Windows names can't contain one, so a
// backslash only ever means "try to escape"), null bytes, and any link or junction (a symlink, or a Windows
// junction) on the way: such a link could point out of the Drive folder, so it is refused outright.
import fs from "node:fs";
import path from "node:path";

export class PathError extends Error {}

function FAIL(why: string): never { throw new PathError(why); }

/** Decode a URL-encoded string until it stops changing (at most a few times), so %2e%2e and %252e%252e both end up seen. */
function fullyDecoded(s: string): string {
  let cur = s;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try { next = decodeURIComponent(cur); } catch { return cur; } // a lone % or broken sequence stays as typed
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

/** A browser path → its name segments, checked. "" or "." gives []. Throws PathError on anything that could leave. */
export function segments(rel: unknown): string[] {
  if (rel === undefined || rel === null || rel === "") return [];
  if (typeof rel !== "string") FAIL("That isn't a path.");
  let s: string = rel;
  if (s.includes("\0")) FAIL("That path isn't allowed.");
  if (/^\w+:/.test(s) || s.startsWith("/") || s.startsWith("\\") || path.isAbsolute(s)) FAIL("Only paths inside the Drive folder are allowed.");
  // Decode fully; a decoded path may reveal separators or dots the raw one hid.
  s = fullyDecoded(s);
  if (s.includes("\0")) FAIL("That path isn't allowed.");
  // Both / and \ count as separators: a name with a backslash can't exist on Windows, and on other systems the
  // server refuses it, so accepting "\" as a separator only ever closes an escape route.
  const parts = s.split(/[/\\]+/);
  const out: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") FAIL("That path would leave the Drive folder.");
    if (p.includes("\0") || p.includes(":")) FAIL("That path isn't allowed.");
    // Windows names can't hold these; refusing keeps the same rules on every system.
    if (/[<>:"|?*]/.test(p) || /[\x00-\x1f]/.test(p)) FAIL(`"${p}" can't be a name here.`);
    out.push(p);
  }
  return out;
}

/** The real (link-free) path of a folder, for comparing against. */
export function realRoot(root: string): string {
  return fs.realpathSync(root);
}

/** Resolve a checked browser path under `root` to an absolute one inside it. Refuses links and junctions on the way.
 *  The result may be a file or folder that does not exist yet (a new name); its last segment need not exist. */
export function resolve(root: string, rel: unknown): string {
  const parts = segments(rel);
  const base = realRoot(root);
  let cur = base;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    let st: fs.Stats | fs.Dirent | null = null;
    try { st = fs.lstatSync(cur); } catch { continue; } // doesn't exist yet: the rest are new names
    if (!st) continue;
    if (st.isSymbolicLink()) FAIL("Links and junctions inside the Drive folder aren't used.");
    if (st.isDirectory()) continue;
    // A file in the way: later segments can't be inside it. The last one may be the file itself.
    if (i < parts.length - 1) FAIL("That path isn't a folder.");
  }
  // The last existing part must really be under the root (a junction further up would have shown as a link already,
  // but check the resolved path as well: it costs nothing).
  const resolved = fs.existsSync(cur) ? fs.realpathSync(cur) : cur;
  // (A whole disk's root, "C:\", already ends with its separator: it is the prefix itself.)
  const inside = base.endsWith(path.sep) ? base : base + path.sep;
  if (resolved !== base && !resolved.startsWith(inside)) FAIL("That path would leave the Drive folder.");
  return cur;
}

/** Like resolve, but the answer must be an existing folder. */
export function resolveDir(root: string, rel: unknown): string {
  const p = resolve(root, rel);
  let st: fs.Stats | null = null;
  try { st = fs.statSync(p); } catch { FAIL("That folder isn't there."); }
  if (!st || !st.isDirectory()) FAIL("That isn't a folder.");
  return p;
}

/** A name for a new file or folder: "name", "name (2)", "name (3)"… as long as those don't exist. The extension
 *  stays at the end ("photo (2).jpg"), and a name that already carries a counter gets a new one. */
export function uniqueName(dir: string, name: string): string {
  if (!fs.existsSync(path.join(dir, name))) return name;
  const ext = path.extname(name);
  let stem = path.basename(name, ext);
  const counted = /^(.*) \((\d+)\)$/.exec(stem);
  if (counted) stem = counted[1];
  for (let n = 2; n < 10000; n++) {
    const cand = `${stem} (${n})${ext}`;
    if (!fs.existsSync(path.join(dir, cand))) return cand;
  }
  FAIL("Too many names taken.");
}