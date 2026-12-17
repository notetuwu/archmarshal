// What dragging in the file tree needs beyond /api/code/rename (which moves): copying, taking something out of the
// way when it's replaced (kept for a while, so the replace can be undone), and writing files dropped in from the
// computer's file manager. As in workspace.ts, every request names a `root` (an absolute path to a folder that
// exists) and every path is checked to stay inside it, links and junctions included (`at`, the same care as there).
//
//   POST /api/code/x/move/check   {root, dir, names}     which of these names are taken in a folder, with a free name for each
//   POST /api/code/x/move/copy    {root, from, to, fromRoot?}   copies a file or folder (409 when `to` is taken)
//   POST /api/code/x/move/move    {root, from, to, fromRoot}    moves one from another folder into this one (409 when `to` is taken)
// (`fromRoot`: the folder `from` is in, when that's another one than `root`, as between two folders of a project. Each
// end is checked to stay inside its own folder.)
//   POST /api/code/x/move/hold    {root, path}           takes a file or folder out of the folder, kept for a while → {id}
//   POST /api/code/x/move/restore {root, id}             puts it back where it was
//   POST /api/code/x/move/upload  {root, dir, dirs?, files: [{path, data}]}   writes files (base64) into a folder, never over one that's there
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

type Reply = (status: number, body: unknown) => void;

const WIN = process.platform === "win32";
/** One dropped file is at most this big, one request carries at most this many; a copy is at most this much. */
const MAX_FILE = 25 * 1024 * 1024,
  MAX_FILES = 500,
  MAX_COPY_ENTRIES = 20000,
  MAX_COPY_BYTES = 2 * 1024 * 1024 * 1024;
/** How long something that was replaced is kept (the toast with Undo is long gone by then). */
const HOLD_MS = 30 * 60 * 1000;
const HELD = path.join(os.tmpdir(), "archmarshal-held");

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public more: object = {},
  ) {
    super(message);
  }
}

const lstat = (p: string) => {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
};
const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const slashes = (p: string) => p.split(path.sep).join("/");
const fold = (p: string) => (WIN ? p.toLowerCase() : p);
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** What went wrong with a file, in plain words. */
function plain(e: any): Bad {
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

// ---- Staying inside the folder (as workspace.ts does) -------------------------------------------------------------------

function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  if (!isDir(root)) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

/** A path in the folder: where it is on disk, and as the page names it. Refused: "..", a path that ends up outside,
 *  names Windows would read as something else, and a path that leaves the folder through a link or junction.
 *  `link`: the last part may itself be a link (it's moved or copied as a link, not followed). */
function at(root: string, raw: unknown, opts: { top?: boolean; link?: boolean } = {}): { full: string; rel: string } {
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
function folderAt(root: string, raw: unknown) {
  const d = at(root, typeof raw === "string" ? raw : "", { top: true });
  if (!isDir(d.full)) throw new Bad(404, "That folder isn't there (anymore).");
  return d;
}
/** One name (no folders in it), as text. */
function nameOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw || raw.length > 255 || /[\\/\0]/.test(raw) || raw === "." || raw === "..")
    throw new Bad(400, "That name can't be used.");
  return raw;
}

// ---- Which names are taken ---------------------------------------------------------------------------------------------

/** A name nothing in the folder has: "notes copy.md", then "notes copy 2.md"… */
function freeName(dirFull: string, name: string, also: Set<string>): string {
  const dot = name.lastIndexOf("."),
    stem = dot > 0 ? name.slice(0, dot) : name,
    ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 1; n < 1000; n++) {
    const next = `${stem} copy${n > 1 ? ` ${n}` : ""}${ext}`;
    if (!lstat(path.join(dirFull, next)) && !also.has(fold(next))) return next;
  }
  throw new Bad(400, "There are too many copies with that name.");
}
function check(root: string, b: any) {
  const d = folderAt(root, b?.dir);
  const names: unknown[] = Array.isArray(b?.names) ? b.names.slice(0, 2000) : [];
  const taken: { name: string; free: string }[] = [],
    given = new Set<string>();
  for (const raw of names) {
    const name = nameOf(raw);
    at(root, path.join(d.full, name), { link: true });
    if (!lstat(path.join(d.full, name))) continue;
    const free = freeName(d.full, name, given);
    given.add(fold(free));
    taken.push({ name, free });
  }
  return { taken };
}

// ---- Copying -----------------------------------------------------------------------------------------------------------

/** How much there is under a path (links not followed); stops counting once it's too much. */
function measure(full: string): { entries: number; bytes: number } {
  let entries = 0,
    bytes = 0;
  const walk = (p: string) => {
    const st = lstat(p);
    if (!st || entries > MAX_COPY_ENTRIES || bytes > MAX_COPY_BYTES) return;
    entries++;
    if (st.isDirectory()) {
      let list: string[] = [];
      try {
        list = fs.readdirSync(p);
      } catch {
        /* can't be read: the copy says so */
      }
      for (const n of list) walk(path.join(p, n));
    } else bytes += st.size;
  };
  walk(full);
  return { entries, bytes };
}

async function copy(root: string, b: any) {
  const from = at(b?.fromRoot ? rootOf(b.fromRoot) : root, b?.from, { link: true }),
    to = at(root, b?.to, { link: true });
  if (!lstat(from.full)) throw new Bad(404, "That isn't there (anymore).");
  if (within(from.full, to.full))
    throw new Bad(
      400,
      fold(from.full) === fold(to.full) ? "That would copy it onto itself." : "A folder can't be copied into itself.",
    );
  if (lstat(to.full)) throw new Bad(409, "There's already something with that name.", { taken: true });
  if (!isDir(path.dirname(to.full))) throw new Bad(404, "That folder isn't there (anymore).");
  const size = measure(from.full);
  if (size.entries > MAX_COPY_ENTRIES || size.bytes > MAX_COPY_BYTES)
    throw new Bad(
      413,
      "That's too much to copy from here (more than 20,000 files, or over 2 GB). Copy it in the file manager instead.",
    );
  try {
    await fs.promises.cp(from.full, to.full, {
      recursive: true,
      force: false,
      errorOnExist: true,
      verbatimSymlinks: true,
    });
  } catch (e) {
    // (Half a copy isn't left lying there.)
    try {
      fs.rmSync(to.full, { recursive: true, force: true });
    } catch {
      /* what's left stays */
    }
    throw plain(e);
  }
  return { ok: true, path: to.rel };
}

// ---- Out of the way, and back --------------------------------------------------------------------------------------------

/** What's held: where it was (root and path) and where it is now. Forgotten (and removed) after a while. */
const held = new Map<string, { root: string; rel: string; full: string; timer: NodeJS.Timeout }>();
// What an earlier run of the server left behind is cleared once it's a day old.
try {
  for (const n of fs.readdirSync(HELD)) {
    const p = path.join(HELD, n),
      st = lstat(p);
    if (st && Date.now() - st.mtimeMs > 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
  }
} catch {
  /* nothing held yet */
}

/** A move that also works to another drive (copied there, then removed here). */
function moveTo(from: string, to: string) {
  try {
    fs.renameSync(from, to);
  } catch (e: any) {
    if (e?.code !== "EXDEV") throw e;
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    fs.rmSync(from, { recursive: true, force: true, maxRetries: 2 });
  }
}
/** Moves a file or folder of another folder (`fromRoot`) into this one. Never over something that's there. */
function move(root: string, b: any) {
  const from = at(rootOf(b?.fromRoot), b?.from, { link: true }),
    to = at(root, b?.to, { link: true });
  if (!from.rel) throw new Bad(400, "A project's folder itself can't be moved from here.");
  if (!lstat(from.full)) throw new Bad(404, "That isn't there (anymore).");
  if (within(from.full, to.full))
    throw new Bad(
      400,
      fold(from.full) === fold(to.full) ? "It's there already." : "A folder can't be moved into itself.",
    );
  if (lstat(to.full)) throw new Bad(409, "There's already something with that name.", { taken: true });
  if (!isDir(path.dirname(to.full))) throw new Bad(404, "That folder isn't there (anymore).");
  try {
    moveTo(from.full, to.full);
  } catch (e) {
    // (To another drive it's copied, then removed: half a copy isn't left lying there while the thing itself still is.)
    try {
      if (lstat(from.full) && lstat(to.full)) fs.rmSync(to.full, { recursive: true, force: true });
    } catch {
      /* what's left stays */
    }
    throw plain(e);
  }
  return { ok: true, path: to.rel };
}
function hold(root: string, b: any) {
  const f = at(root, b?.path, { link: true });
  if (!lstat(f.full)) throw new Bad(404, "That isn't there (anymore).");
  const id = crypto.randomBytes(9).toString("hex"),
    box = path.join(HELD, id),
    full = path.join(box, path.basename(f.full));
  try {
    fs.mkdirSync(box, { recursive: true });
    moveTo(f.full, full);
  } catch (e) {
    try {
      if (lstat(f.full)) fs.rmSync(box, { recursive: true, force: true });
    } catch {
      /* stays */
    }
    throw plain(e);
  }
  const timer = setTimeout(() => {
    held.delete(id);
    try {
      fs.rmSync(box, { recursive: true, force: true });
    } catch {
      /* cleared another day */
    }
  }, HOLD_MS);
  timer.unref?.();
  held.set(id, { root, rel: f.rel, full, timer });
  return { ok: true, id };
}
function restore(root: string, b: any) {
  const h = typeof b?.id === "string" ? held.get(b.id) : undefined;
  if (!h || fold(h.root) !== fold(root)) throw new Bad(404, "What was replaced isn't kept anymore.");
  const to = at(root, h.rel, { link: true });
  if (lstat(to.full)) throw new Bad(409, "Something else has that name now, so what was replaced can't be put back.");
  try {
    fs.mkdirSync(path.dirname(to.full), { recursive: true });
    moveTo(h.full, to.full);
  } catch (e) {
    throw plain(e);
  }
  clearTimeout(h.timer);
  held.delete(b.id);
  try {
    fs.rmSync(path.dirname(h.full), { recursive: true, force: true });
  } catch {
    /* an empty folder is left */
  }
  return { ok: true, path: to.rel };
}

// ---- Files dropped in from outside ----------------------------------------------------------------------------------------

/** Writes each file under `dir` (its `path` may have folders, which are made). A file that's already there is left
 *  as it is and named in `skipped`: the page asks about taken names before it sends. */
function upload(root: string, b: any) {
  const d = folderAt(root, b?.dir);
  const files: any[] = Array.isArray(b?.files) ? b.files : [],
    dirs: unknown[] = Array.isArray(b?.dirs) ? b.dirs : [];
  if (files.length + dirs.length > MAX_FILES)
    throw new Bad(413, `That's too many files at once (more than ${MAX_FILES}).`);
  const inDir = (raw: unknown) => {
    if (typeof raw !== "string" || !raw || path.isAbsolute(raw) || /^[\\/]/.test(raw))
      throw new Bad(400, "Say which path.");
    return at(root, path.join(d.full, raw));
  };
  const made: string[] = [],
    skipped: string[] = [];
  // Everything is checked before anything is written: one path that's refused means nothing of this request is made.
  const folders = dirs.map(inDir),
    todo = files.map((file) => {
      const f = inDir(file?.path);
      if (typeof file?.data !== "string") throw new Bad(400, "A file came without what's in it.");
      // (Four letters of base64 are three bytes: too big is seen before it's unpacked.)
      if (file.data.length > (MAX_FILE * 4) / 3 + 8)
        throw new Bad(
          413,
          `"${path.basename(f.full)}" is too big to bring in this way (over 25 MB). Copy it in the file manager instead.`,
        );
      return { f, text: file.data as string };
    });
  for (const f of folders) {
    try {
      fs.mkdirSync(f.full, { recursive: true });
    } catch (e) {
      throw plain(e);
    }
  }
  for (const { f, text } of todo) {
    const data = Buffer.from(text, "base64");
    try {
      fs.mkdirSync(path.dirname(f.full), { recursive: true });
      fs.writeFileSync(f.full, data, { flag: "wx" });
      made.push(f.rel);
    } catch (e: any) {
      if (e?.code === "EEXIST") skipped.push(f.rel);
      else throw plain(e);
    }
  }
  return { ok: true, made, skipped };
}

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "POST") return false;
  try {
    switch (rest) {
      case "/check":
        reply(200, check(rootOf(body?.root), body));
        break;
      case "/copy":
        reply(200, await copy(rootOf(body?.root), body));
        break;
      case "/move":
        reply(200, move(rootOf(body?.root), body));
        break;
      case "/hold":
        reply(200, hold(rootOf(body?.root), body));
        break;
      case "/restore":
        reply(200, restore(rootOf(body?.root), body));
        break;
      case "/upload":
        reply(200, upload(rootOf(body?.root), body));
        break;
      default:
        return false;
    }
  } catch (e) {
    const bad = plain(e);
    reply(bad.status, { error: bad.message, ...bad.more });
  }
  return true;
}
