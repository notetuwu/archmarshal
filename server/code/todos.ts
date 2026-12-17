// The To-dos tab of the code view's side bar (src/code/side/TodoPanel.tsx), from the server's side: it reads through a
// folder for the lines that may hold a to-do (a TODO, FIXME, BUG, HACK, NOTE or XXX, or a "[ ]" / "[x]" box) and
// ticks a box in a file that isn't open in the editor. What a line really is (which kind, whether it's in a comment)
// is decided by the page (src/code/side/todo-scan.ts), which reads the open files' text the same way; here only the
// lines that could be one are picked out, so a big folder is a short answer.
//
//   POST /api/code/x/todos        {root, open?: string[]}             → {files: [{path, lines: [[line, text], …]}], known, scanned, more}
//   POST /api/code/x/todos/tick   {root, path, line, col, done, expect?}  → {ok, mtime}
//
// Left out: what git ignores (git itself is asked for the files; without git the folder is walked), the folders that
// hold what was fetched or built, links (never followed, so nothing outside the folder is read), files that aren't
// text, and files over 1 MB. A file is read again only when its size or time changed.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

type Reply = (status: number, body: unknown) => void;
/** A file's lines that may hold a to-do: the line's number (from 1) and its text (the first KEEP characters). */
type Lines = [number, string][];

const WIN = process.platform === "win32";
const MAX_FILES = 30_000,
  MAX_SIZE = 1024 * 1024,
  MAX_LINE = 2000,
  KEEP = 400,
  PER_FILE = 400,
  MAX_HITS = 6000;
/** The same folders the tree shows dimmed (server/code/workspace.ts): fetched or built, not the project. */
const HEAVY = new Set([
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
/** Files that are never text worth reading for to-dos: pictures, archives, programs, fonts, what a tool wrote. */
const SKIP =
  /\.(png|jpe?g|gif|webp|avif|bmp|ico|icns|svg|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|jar|war|exe|dll|so|dylib|bin|dat|db|sqlite3?|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|flac|psd|ai|class|o|obj|a|lib|pyc|pyo|wasm|node|map|lock|snap|onnx|gguf|safetensors|pack|idx|tmp)$|\.min\.(js|css)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json)$/i;
/** What a line must have to be looked at by the page (todo-scan.ts has the same). */
const MAYBE = /\b(?:TODO|FIXME|BUG|HACK|NOTE|XXX)\b|@(?:todo|fixme|bug|hack|note|xxx)\b|\[[ xX]\]/g;

/** An answer that isn't 200 (extras.ts sends `status` and the words). */
class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const lstat = (p: string) => {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
};
const slashes = (p: string) => p.split(path.sep).join("/");
const fold = (p: string) => (WIN ? p.toLowerCase() : p);
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

// ---- Staying inside the folder (as server/code/workspace.ts does) -----------------------------------------------------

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
function at(root: string, raw: unknown): { full: string; rel: string } {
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

// ---- Which files -------------------------------------------------------------------------------------------------------

/** The files git knows or would add (so not what it ignores), relative to the folder; null without git or a repository. */
function gitFiles(root: string): Promise<string[] | null> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0,
      over = false;
    const child = spawn(
      "git",
      [
        "--no-optional-locks",
        "-C",
        root,
        "-c",
        "core.quotepath=off",
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
      ],
      { windowsHide: true, timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    child.on("error", () => done(null));
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 48e6) {
        over = true;
        child.kill();
      } else chunks.push(c);
    });
    child.on("close", (code) =>
      done(code === 0 && !over ? Buffer.concat(chunks).toString("utf8").split("\0").filter(Boolean) : null),
    );
  });
}

/** Without git: every file under the folder, the heavy folders and links left out. */
async function walk(root: string): Promise<string[]> {
  const out: string[] = [],
    todo = [""];
  while (todo.length && out.length <= MAX_FILES) {
    const dir = todo.pop()!;
    let names: fs.Dirent[];
    try {
      names = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) {
      const rel = dir ? `${dir}/${d.name}` : d.name;
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) {
        if (!HEAVY.has(d.name)) todo.push(rel);
      } else if (d.isFile()) out.push(rel);
    }
  }
  return out;
}

/** The folder's files (what git ignores and the heavy folders left out), relative to it; `more`: there are more. */
export async function listFiles(root: string): Promise<{ files: string[]; more: boolean }> {
  let files = (await gitFiles(root)) ?? (await walk(root));
  // (A name with ".." or a drive in it can't come from either, but nothing that could leave the folder gets through.)
  files = [...new Set(files)].filter(
    (f) => !path.isAbsolute(f) && !f.split("/").some((s) => s === ".." || HEAVY.has(s)),
  );
  const more = files.length > MAX_FILES;
  return { files: more ? files.slice(0, MAX_FILES) : files, more };
}

// ---- Reading them --------------------------------------------------------------------------------------------------------

/** The lines of a text that may hold a to-do. */
function linesOf(text: string): Lines {
  const out: Lines = [];
  let line = 1,
    counted = 0,
    m: RegExpExecArray | null;
  MAYBE.lastIndex = 0;
  while (out.length < PER_FILE && (m = MAYBE.exec(text))) {
    const start = m.index ? text.lastIndexOf("\n", m.index - 1) + 1 : 0;
    let end = text.indexOf("\n", m.index);
    if (end < 0) end = text.length;
    for (;;) {
      const i = text.indexOf("\n", counted);
      if (i < 0 || i >= start) break;
      line++;
      counted = i + 1;
    }
    // (A very long line is something packed or generated, not written.)
    if (end - start <= MAX_LINE) out.push([line, text.slice(start, end).replace(/\r$/, "").slice(0, KEEP)]);
    if (end >= text.length) break;
    MAYBE.lastIndex = end + 1;
  }
  return out;
}

/** What was found per folder and file, kept while the file's size and time stay the same. */
interface Seen {
  size: number;
  mtime: number;
  lines: Lines;
}
const caches = new Map<string, Map<string, Seen>>();
const running = new Map<string, Promise<{ byFile: Map<string, Seen>; more: boolean }>>();

/** Reads a file's lines, or nothing: not a plain file (a link, a folder), too big, not text. */
async function readOne(root: string, rel: string, had: Seen | undefined): Promise<Seen | null> {
  const full = path.join(root, rel);
  let st: fs.Stats;
  try {
    st = await fs.promises.lstat(full);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  if (had && had.size === st.size && had.mtime === st.mtimeMs) return had;
  const seen: Seen = { size: st.size, mtime: st.mtimeMs, lines: [] };
  if (!st.size || st.size > MAX_SIZE) return seen;
  let buf: Buffer;
  try {
    buf = await fs.promises.readFile(full);
  } catch {
    return null;
  }
  if (buf.subarray(0, 8192).includes(0)) return seen;
  seen.lines = linesOf(buf.toString("utf8"));
  return seen;
}

/** Looks through a folder, one look at a time per folder: who asks while one is under way gets the next one, which
 *  starts when that one is done (so the answer is never older than the question). */
const queued = new Map<string, Promise<{ byFile: Map<string, Seen>; more: boolean }>>();
function scan(root: string): Promise<{ byFile: Map<string, Seen>; more: boolean }> {
  const k = fold(root),
    going = running.get(k);
  if (going) {
    let next = queued.get(k);
    if (!next)
      queued.set(
        k,
        (next = going
          .catch(() => {})
          .then(() => {
            queued.delete(k);
            return scan(root);
          })),
      );
    return next;
  }
  const work = (async () => {
    const { files, more } = await listFiles(root);
    const had = caches.get(k) || new Map<string, Seen>(),
      now = new Map<string, Seen>();
    const list = files.filter((f) => !SKIP.test(f));
    let i = 0;
    await Promise.all(
      Array.from({ length: Math.min(48, list.length) }, async () => {
        while (i < list.length) {
          const rel = list[i++];
          const seen = await readOne(root, rel, had.get(rel));
          if (seen) now.set(rel, seen);
        }
      }),
    );
    if (caches.size > 12) caches.clear();
    caches.set(k, now);
    return { byFile: now, more };
  })().finally(() => running.delete(k));
  running.set(k, work);
  return work;
}

async function found(body: any) {
  const root = rootOf(body?.root);
  const { byFile, more } = await scan(root);
  const files: { path: string; lines: Lines }[] = [];
  let hits = 0,
    cut = more;
  for (const [rel, seen] of byFile) {
    if (!seen.lines.length) continue;
    if (hits + seen.lines.length > MAX_HITS) {
      cut = true;
      break;
    }
    hits += seen.lines.length;
    files.push({ path: rel, lines: seen.lines });
  }
  // Which of the files open in the editor belong to what's looked through (their text is read by the page itself).
  const open: unknown[] = Array.isArray(body?.open) ? body.open.slice(0, 500) : [];
  const known = open.filter((p): p is string => typeof p === "string" && byFile.has(p));
  return { files, known, scanned: byFile.size, more: cut };
}

// ---- Ticking a box -------------------------------------------------------------------------------------------------------

/** Ticks or unticks the box at a line of a file on disk: only that one character changes, and only when the line still
 *  is what the page saw (`expect`: its first KEEP characters) and still has a box there. */
function tick(b: any): { ok: true; mtime: number } {
  const root = rootOf(b?.root),
    f = at(root, b?.path);
  const line = Math.floor(Number(b?.line)),
    col = Math.floor(Number(b?.col));
  if (!(line >= 1) || !(col >= 1)) throw new Bad(400, "Say which line and where the box is in it.");
  const st = lstat(f.full);
  if (!st) throw new Bad(404, "That file isn't there (anymore).");
  if (!st.isFile()) throw new Bad(400, "That isn't a plain file.");
  if (st.size > MAX_SIZE) throw new Bad(400, "That file is too big to change from here.");
  const buf = fs.readFileSync(f.full);
  let text: string;
  try {
    if (buf.subarray(0, 8192).includes(0)) throw new Error("binary");
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    throw new Bad(400, "That file isn't plain text.");
  }
  let start = 0;
  for (let n = 1; n < line; n++) {
    const i = text.indexOf("\n", start);
    if (i < 0) {
      start = -1;
      break;
    }
    start = i + 1;
  }
  const changed = () => new Bad(409, "That line changed since it was read. Look again, then tick it.");
  if (start < 0) throw changed();
  let end = text.indexOf("\n", start);
  if (end < 0) end = text.length;
  const was = text.slice(start, end).replace(/\r$/, "");
  // (`col`: where the "[" is, from 1.)
  if (
    (typeof b?.expect === "string" && was.slice(0, KEEP) !== b.expect) ||
    was[col - 1] !== "[" ||
    was[col + 1] !== "]" ||
    !/[ xX]/.test(was[col] || "")
  )
    throw changed();
  const next = text.slice(0, start + col) + (b?.done ? "x" : " ") + text.slice(start + col + 1);
  if (next === text) return { ok: true, mtime: st.mtimeMs };
  // Written beside it first, then put in its place, so nothing ever reads half of it (the name is one the folder's
  // watcher leaves out).
  const tmp = path.join(
    path.dirname(f.full),
    `.${path.basename(f.full)}.am-${crypto.randomBytes(4).toString("hex")}.tmp`,
  );
  try {
    fs.writeFileSync(tmp, next, WIN ? {} : { mode: st.mode });
    try {
      fs.renameSync(tmp, f.full);
    } catch (e: any) {
      // (Another program has it open, which stops the swap on Windows but not always writing into it.)
      if (!["EPERM", "EACCES", "EBUSY"].includes(e?.code)) throw e;
      fs.writeFileSync(f.full, next);
    }
  } catch (e: any) {
    throw new Bad(
      400,
      ["EPERM", "EACCES", "EBUSY"].includes(e?.code)
        ? "The file can't be changed right now (no permission, or another program has it open)."
        : String(e?.message || e),
    );
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* renamed away */
    }
  }
  return { ok: true, mtime: fs.statSync(f.full).mtimeMs };
}

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "POST") return false;
  if (rest === "" || rest === "/") {
    reply(200, await found(body));
    return true;
  }
  if (rest === "/tick") {
    reply(200, tick(body));
    return true;
  }
  return false;
}
