// Keeping every path the browser sends inside a drive (Drive, server/drive/routes.ts). Nothing else touches the disk with a browser path.
//
// What is refused: `..` segments (in any encoding — the path is decoded again and again until it stops changing, and
// looked at; but what's used is the path as it was given, or a folder really called "My%20files" would be taken for
// "My files", and closed to a guest under a name it doesn't have), absolute paths and drive letters, backslashes as separators (Windows names can't contain one, so a
// backslash only ever means "try to escape"), null bytes, and any link or junction (a symlink, or a Windows
// junction) on the way: such a link could point out of the Drive folder, so it is refused outright. On Windows also
// what Windows quietly turns into another name — a trailing dot or space ("Beta." is "Beta"), and the device names
// (CON, NUL, COM1…) — so a name always means the one thing it says. Where a path is compared rather than opened
// (the sharing overrides), canonicalRel gives its real spelling on the disk: Windows matches names whatever their case
// and by their short 8.3 forms too ("BETAFO~1"), and only the real spelling can be compared safely.
import fs from "node:fs";
import path from "node:path";

export class PathError extends Error {}

const WIN = process.platform === "win32";

function FAIL(why: string): never {
  throw new PathError(why);
}

/** Decode a URL-encoded string until it stops changing (at most a few times), so %2e%2e and %252e%252e both end up seen. */
function fullyDecoded(s: string): string {
  let cur = s;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try {
      next = decodeURIComponent(cur);
    } catch {
      return cur;
    } // a lone % or broken sequence stays as typed
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

/** A browser path → its name segments, checked, spelled as given. "" or "." gives []. Throws PathError on anything that
 *  could leave. */
export function segments(rel: unknown): string[] {
  if (rel === undefined || rel === null || rel === "") return [];
  if (typeof rel !== "string") FAIL("That isn't a path.");
  const s: string = rel;
  if (s.includes("\0")) FAIL("That path isn't allowed.");
  if (/^\w+:/.test(s) || s.startsWith("/") || s.startsWith("\\") || path.isAbsolute(s))
    FAIL("Only paths inside the Drive folder are allowed.");
  // Decode fully; a decoded path may reveal separators or dots the raw one hid.
  const bare = fullyDecoded(s);
  if (bare.includes("\0")) FAIL("That path isn't allowed.");
  if (bare.split(/[/\\]+/).includes("..")) FAIL("That path would leave the Drive folder.");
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
    if (WIN && (/[. ]$/.test(p) || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i.test(p)))
      FAIL(`"${p}" can't be a name here.`);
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
    try {
      st = fs.lstatSync(cur);
    } catch {
      continue;
    } // doesn't exist yet: the rest are new names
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

/** A checked browser path under `root`, spelled as it really is on the disk (its case, its long names; "/" between
 *  them): the part that exists is read back from the disk, the rest (new names) is kept as given. Refuses what
 *  segments refuses, and a path whose real place isn't under the root. For comparing paths — never for opening them
 *  (resolve does that, with its checks for links). */
export function canonicalRel(root: string, rel: unknown): string {
  const parts = segments(rel);
  const base = fs.realpathSync.native(root);
  let cur = base,
    i = 0;
  for (; i < parts.length; i++) {
    const next = path.join(cur, parts[i]);
    if (!fs.existsSync(next)) break;
    cur = fs.realpathSync.native(next);
  }
  const real = path.relative(base, cur);
  if (real.startsWith("..") || path.isAbsolute(real)) FAIL("That path would leave the Drive folder.");
  return [...real.split(path.sep).filter(Boolean), ...parts.slice(i)].join("/");
}

/** Like resolve, but the answer must be an existing folder. */
export function resolveDir(root: string, rel: unknown): string {
  const p = resolve(root, rel);
  let st: fs.Stats | null = null;
  try {
    st = fs.statSync(p);
  } catch {
    FAIL("That folder isn't there.");
  }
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
  // (The folder's names are read once: asking the disk for each number held the program up for a fifth of a second.)
  const fold = (s: string) => (WIN ? s.toLowerCase() : s),
    taken = new Set(fs.readdirSync(dir).map(fold));
  for (let n = 2; n < 10000; n++) {
    const cand = `${stem} (${n})${ext}`;
    if (!taken.has(fold(cand)) && !fs.existsSync(path.join(dir, cand))) return cand;
  }
  FAIL("Too many names taken.");
}
