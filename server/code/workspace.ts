// The folder a chat in code mode works in: looking for one, its tree, reading and saving its files, watching it
// (shared/code.ts says what goes over the line). Everything here reads and writes files on this computer, so every
// request names a `root` (an absolute path to a folder that exists) and every path in it is checked to stay inside
// that folder, links and junctions included (`at`).
//
//   GET  /api/code/places                  where to look for a folder (home, Desktop, Documents, a code folder, the drives)
//   GET  /api/code/folders?path=           the folders in one, for the folder picker
//   GET  /api/code/tree?root=&dir=         one folder's entries, with what git says of them
//   GET  /api/code/file?root=&path=        a file's text            PUT /api/code/file {root, path, text, mtime?}
//   POST /api/code/new {root, path, dir?}  POST /api/code/rename {root, from, to}  POST /api/code/delete {root, path}
//   POST /api/code/explorer {root, path}  show a file or folder in the operating system's file manager
//   GET  /api/code/git?root=               the branch and what changed
//   GET  /api/code/watch?root=             what changes in the folder, as it happens (server-sent events)
//   POST /api/code/mkdir {path, name}      a new folder anywhere (the picker's "New folder")
//   GET  /api/code/log?root=&path=&skip=&limit=   GET /api/code/show?root=&path=&rev=   GET /api/code/commit?root=&rev=
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import type http from "node:http";
import { DATA } from "../store";
import type {
  FileText,
  FolderList,
  GitCommit,
  GitCommitInfo,
  GitLog,
  GitShow,
  GitState,
  Place,
  TreeEntry,
  TreeList,
  WatchEvent,
} from "../../shared/code";

type Reply = (status: number, body: unknown) => void;
type Mark = "M" | "A" | "D";

const WIN = process.platform === "win32";
/** A listing is cut here; a text file past MAX_TEXT isn't sent (`tooBig`). */
const MAX_ENTRIES = 2000,
  MAX_TEXT = 2 * 1024 * 1024,
  MAX_GIT_OUT = 48e6;
/** Folders that hold what was fetched or built, not the project: shown dimmed, and what happens in them isn't told. */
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
/** The file a save is written to first (then renamed over the real one): never told about by the watcher. */
const TEMP = /\.am-[0-9a-f]{8}\.tmp$/;
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** An answer that isn't 200: `status`, the words, and what else goes with them. */
class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public more: object = {},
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
/** One spelling for a folder or a path, where the computer doesn't tell capitals apart. */
const fold = (p: string) => (WIN ? p.toLowerCase() : p);
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** What went wrong with a file, in plain words. */
function plain(e: any): { status: number; error: string } {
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

// ---- Staying inside the folder ---------------------------------------------------------------------------------------

/** The folder a request is about: an absolute path to one that exists. */
function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  if (!isDir(root)) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

/** A path in the folder: where it is on disk, and as the page names it (relative, forward slashes; "" is the folder
 *  itself). Refused: "..", a path that ends up outside, names Windows would read as something else, and a path that
 *  leaves the folder through a link or junction. `link`: the last part may itself be a link (it's about to be
 *  renamed or removed, not followed). */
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
  // Through links: the deepest part that exists, as it really is, must be in the folder as it really is.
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

// ---- Looking for a folder --------------------------------------------------------------------------------------------

/** The starting points of the folder picker: home, Desktop, Documents, where the code is kept if that's plain, the drives. */
export function places(): Place[] {
  const home = os.homedir(),
    out: Place[] = [];
  const add = (p: string | undefined, name: string, kind: Place["kind"]) => {
    if (!p || !isDir(p)) return false;
    const full = path.resolve(p);
    if (!out.some((x) => fold(x.path) === fold(full))) out.push({ path: full, name, kind });
    return true;
  };
  add(home, "Home", "home");
  // (OneDrive moves Desktop and Documents into its own folder on some computers.)
  const cloud = process.env.OneDrive || process.env.OneDriveConsumer;
  for (const name of ["Desktop", "Documents", "Pictures", "Downloads"])
    add(path.join(home, name), name, "folder") || (cloud && add(path.join(cloud, name), name, "folder"));
  for (const p of [
    "Documents/code",
    "code",
    "Code",
    "Documents/GitHub",
    "source/repos",
    "Projects",
    "projects",
    "dev",
    "src",
    "repos",
    "git",
  ]) {
    const full = path.join(home, p);
    if (add(full, path.basename(full), "folder")) break;
  }
  add(cloud, "OneDrive", "folder");
  add(process.env.OneDriveCommercial, "OneDrive (work)", "folder");
  if (WIN) {
    for (let c = 67; c <= 90; c++) {
      const d = `${String.fromCharCode(c)}:\\`;
      if (fs.existsSync(d)) out.push({ path: d, name: `${String.fromCharCode(c)}:`, kind: "drive" });
    }
  } else if (process.platform === "darwin") {
    try {
      for (const v of fs.readdirSync("/Volumes")) add(path.join("/Volumes", v), v, "drive");
    } catch {
      /* none */
    }
  } else add("/", "Computer", "drive");
  return out;
}

/** Folders of Windows itself that only get in the way of looking for a project (most can't even be opened). */
const SYSTEM =
  /^(system volume information|recovery|config\.msi|documents and settings|application data|local settings|my documents|nethood|printhood|recent|sendto|start menu|templates|cookies|msocache|perflogs)$/i;

/** The folders in a folder (no path: in home). Hidden ones and the system's are left out. */
function folders(raw: string | null, withFiles: boolean) {
  const p = raw ? rootOf(raw) : os.homedir();
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(p, { withFileTypes: true });
  } catch (e: any) {
    throw new Bad(
      400,
      e?.code === "EPERM" || e?.code === "EACCES" ? "This folder can't be opened (no permission)." : plain(e).error,
    );
  }
  let list: { name: string; path: string; modified?: number }[] = [],
    files: { name: string; path: string; size: number; modified: number }[] = [];
  for (const d of names) {
    if (d.name.startsWith(".") || d.name.startsWith("$") || (WIN && SYSTEM.test(d.name))) continue;
    const full = path.join(p, d.name);
    if (d.isDirectory() || (d.isSymbolicLink() && isDir(full))) list.push({ name: d.name, path: full });
    else if (withFiles && !/^(desktop\.ini|thumbs\.db|ntuser\..*)$/i.test(d.name))
      files.push({ name: d.name, path: full, size: 0, modified: 0 });
  }
  list = list.sort((a, b) => byName.compare(a.name, b.name)).slice(0, MAX_ENTRIES);
  files = files.sort((a, b) => byName.compare(a.name, b.name)).slice(0, 500);
  for (const f of list) {
    try {
      f.modified = fs.statSync(f.path).mtimeMs;
    } catch {
      /* can't be looked at */
    }
  }
  files = files.filter((f) => {
    try {
      const st = fs.statSync(f.path);
      f.size = st.size;
      f.modified = st.mtimeMs;
      return st.isFile();
    } catch {
      return false;
    }
  });
  const parent = path.dirname(p);
  return {
    path: p,
    parent: parent === p ? "" : parent,
    folders: list,
    ...(withFiles ? { files } : {}),
    git: fs.existsSync(path.join(p, ".git")),
  } satisfies FolderList;
}

/** POST /api/code/mkdir: one new, plain folder in a folder that exists (the picker's "New folder"). */
function mkdir(b: any): { path: string } {
  const parent = rootOf(b?.path),
    name = typeof b?.name === "string" ? b.name.trim() : "";
  if (!name || name === "." || name === "..") throw new Bad(400, "Give the folder a name.");
  if (
    name.length > 120 ||
    /[<>:"/\\|?*\u0000-\u001f]/.test(name) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i.test(name)
  )
    throw new Bad(400, "That name can't be used for a folder.");
  const full = path.join(parent, name);
  if (path.dirname(full) !== parent && fold(path.dirname(full)) !== fold(parent))
    throw new Bad(400, "That name can't be used for a folder.");
  if (lstat(full)) throw new Bad(409, "There's already something with that name here.");
  fs.mkdirSync(full);
  return { path: full };
}

// ---- Git ---------------------------------------------------------------------------------------------------------------

let gitMissingUntil = 0;
/** Runs git in a folder, hidden, and gives what it printed (UTF-8). It never takes git's own locks, so asking for the
 *  state doesn't itself change .git (which the watcher would see as a change). */
function git(root: string, args: string[], input = "", timeout = 10_000): Promise<{ ok: boolean; out: string }> {
  return new Promise((done) => {
    if (Date.now() < gitMissingUntil) return done({ ok: false, out: "" });
    const chunks: Buffer[] = [];
    let size = 0,
      over = false;
    const child = spawn("git", ["--no-optional-locks", "-C", root, "-c", "core.quotepath=off", ...args], {
      windowsHide: true,
      timeout,
      stdio: ["pipe", "pipe", "ignore"],
    });
    child.on("error", (e: any) => {
      if (e?.code === "ENOENT") gitMissingUntil = Date.now() + 60_000;
      done({ ok: false, out: "" });
    });
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_GIT_OUT) {
        over = true;
        child.kill();
      } else chunks.push(c);
    });
    child.on("close", (code) => done({ ok: code === 0 && !over, out: Buffer.concat(chunks).toString("utf8") }));
    child.stdin.on("error", () => {
      /* it ended before reading */
    });
    child.stdin.end(input);
  });
}

/** Whether a folder is (in) a repository: where it lies in it ("" at its top, "sub/dir/" below), null when not. Kept a
 *  while; asked again when a .git comes or goes. */
const repos = new Map<string, { prefix: string | null; at: number }>();
async function repoOf(root: string): Promise<string | null> {
  const k = fold(root),
    had = repos.get(k);
  if (had && Date.now() - had.at < 30_000) return had.prefix;
  let prefix: string | null = null;
  if (fs.existsSync(path.join(root, ".git"))) prefix = "";
  else {
    const r = await git(root, ["rev-parse", "--show-prefix"], "", 5000);
    if (r.ok) prefix = r.out.replace(/\r?\n$/, "");
  }
  if (repos.size > 200) repos.clear();
  repos.set(k, { prefix, at: Date.now() });
  return prefix;
}

/** A repository's state as last asked: what the page gets, and the same by path (`dirs`: every folder with a change in it). */
interface Snap {
  state: GitState;
  prefix: string;
  marks: Map<string, Mark>;
  dirs: Set<string>;
}
const NO_REPO = (): Snap => ({
  state: { repo: false, branch: "", changes: [] },
  prefix: "",
  marks: new Map(),
  dirs: new Set(),
});
const snaps = new Map<string, { at: number; snap: Promise<Snap> }>();

/** The state, asked of git at most every 2 seconds; while the folder is watched, only after something changed in it. */
function gitSnap(root: string): Promise<Snap> {
  const k = fold(root),
    had = snaps.get(k);
  if (had && Date.now() - had.at < (watches.has(k) ? 30_000 : 2000)) return had.snap;
  const snap = readGit(root).catch(NO_REPO);
  if (snaps.size > 50) snaps.clear();
  snaps.set(k, { at: Date.now(), snap });
  return snap;
}

async function readGit(root: string): Promise<Snap> {
  const prefix = await repoOf(root);
  if (prefix === null) return NO_REPO();
  const r = await git(root, ["status", "--porcelain=v1", "-z", "-uall", "-b", "--", "."]);
  if (!r.ok) return NO_REPO();
  const marks = new Map<string, Mark>(),
    dirs = new Set<string>();
  let branch = "";
  const put = (p: string, m: Mark) => {
    if (prefix && !p.startsWith(prefix)) return;
    p = p.slice(prefix.length).replace(/\/$/, "");
    if (!p) return;
    marks.set(p, m);
    for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) {
      const d = p.slice(0, i);
      if (dirs.has(d)) break;
      dirs.add(d);
    }
  };
  const parts = r.out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    if (e.startsWith("## ")) {
      branch = e.slice(3);
      continue;
    }
    const x = e[0],
      y = e[1],
      p = e.slice(3);
    // (A moved or copied file comes as two paths: the new one, then where it came from.)
    if (x === "R" || y === "R" || x === "C" || y === "C") {
      const from = parts[++i];
      if (from && (x === "R" || y === "R")) put(from, "D");
      put(p, "A");
    } else put(p, x === "?" ? "A" : x === "D" || y === "D" ? "D" : x === "A" ? "A" : "M");
  }
  const unborn = branch.match(/^(?:No commits yet on|Initial commit on) (.+)$/);
  if (unborn) branch = unborn[1];
  else if (branch.startsWith("HEAD (no branch)"))
    branch = (await git(root, ["rev-parse", "--short", "HEAD"], "", 5000)).out.trim() || "HEAD";
  else branch = branch.split("...")[0].split(" ")[0];
  const changes = [...marks].map(([p, m]) => ({ path: p, git: m })).sort((a, b) => byName.compare(a.path, b.path));
  return { state: { repo: true, branch, changes }, prefix, marks, dirs };
}

/** Which of these paths .gitignore leaves out. Remembered per folder for the same names, until a .gitignore changes. */
const ignores = new Map<string, { sig: string; set: Set<string>; at: number }>();
async function ignoredOf(root: string, dir: string, paths: string[]): Promise<Set<string>> {
  if (!paths.length) return new Set();
  const k = `${fold(root)}\n${dir}`,
    sig = paths.join("\0"),
    had = ignores.get(k);
  if (had && had.sig === sig && Date.now() - had.at < (watches.has(fold(root)) ? 60_000 : 5000)) return had.set;
  const r = await git(root, ["check-ignore", "-z", "--stdin"], sig + "\0", 8000);
  const set = new Set(
    r.out
      .split("\0")
      .filter(Boolean)
      .map((p) => p.replace(/\/$/, "")),
  );
  if (ignores.size > 400) ignores.clear();
  ignores.set(k, { sig, set, at: Date.now() });
  return set;
}
function forgetIgnores(root: string) {
  const pre = `${fold(root)}\n`;
  for (const k of ignores.keys()) if (k.startsWith(pre)) ignores.delete(k);
}

// ---- Git's history -----------------------------------------------------------------------------------------------------

const COMMIT = "%H%x1f%h%x1f%s%x1f%an%x1f%at";
function commitOf(line: string): GitCommit {
  const [id = "", short = "", subject = "", author = "", at = "0"] = line.split("\x1f");
  return { id, short, subject, author, at: Number(at) * 1000 };
}
/** A commit as the page names it: 7 to 40 hex digits, nothing git could read as anything else. */
function revOf(raw: unknown): string {
  if (typeof raw !== "string" || !/^[0-9a-f]{7,40}$/i.test(raw)) throw new Bad(400, "Say which commit.");
  return raw.toLowerCase();
}
/** "M\0path\0", "R100\0from\0to\0"… as git lists a commit's files with -z: each file and what happened to it. A moved
 *  file is two: gone from where it was, new where it is (`from` says which belong together). */
function namesOf(out: string): { path: string; git: Mark; from?: string }[] {
  const parts = out.split("\0"),
    list: { path: string; git: Mark; from?: string }[] = [];
  for (let i = 0; i + 1 < parts.length; i++) {
    const s = parts[i].trim()[0];
    if (!s) continue;
    if (s === "R" || s === "C") {
      const from = parts[++i],
        to = parts[++i];
      if (s === "R") list.push({ path: from, git: "D" });
      list.push({ path: to, git: "A", from });
    } else list.push({ path: parts[++i], git: s === "A" ? "A" : s === "D" ? "D" : "M" });
  }
  return list;
}

/** GET /api/code/log: the commits that touched a file (through its renames), or the repository's; newest first. */
async function log(root: string, query: URLSearchParams): Promise<GitLog> {
  const prefix = await repoOf(root);
  if (prefix === null) return { repo: false, commits: [] };
  const file = query.get("path") ? at(root, query.get("path")).rel : "";
  const skip = Math.max(0, Math.floor(Number(query.get("skip")) || 0)),
    limit = Math.min(200, Math.max(1, Math.floor(Number(query.get("limit")) || 30)));
  const r = await git(
    root,
    [
      "log",
      `--format=%x1e${COMMIT}`,
      `--skip=${skip}`,
      `--max-count=${limit + 1}`,
      ...(file ? ["--follow", "--", file] : ["--shortstat"]),
    ],
    "",
    15_000,
  );
  // (No commits yet: git says so as an error; that's an empty history.)
  const commits = r.out
    .split("\x1e")
    .slice(1)
    .map((block) => {
      const [line, ...rest] = block.split("\n"),
        c = commitOf(line),
        n = rest.join("\n").match(/(\d+) files? changed/);
      if (!file && n) c.files = Number(n[1]);
      return c;
    })
    .filter((c) => c.id);
  return { repo: true, commits: commits.slice(0, limit), ...(commits.length > limit ? { more: true } : {}) };
}

/** GET /api/code/show: a file as it was at a commit and just before it, under the name it had then. */
async function show(root: string, query: URLSearchParams): Promise<GitShow> {
  const f = at(root, query.get("path")),
    rev = revOf(query.get("rev")),
    prefix = await repoOf(root);
  if (prefix === null) throw new Bad(400, "This folder isn't a git repository.");
  const id = (await git(root, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], "", 5000)).out.trim();
  if (!/^[0-9a-f]{40,64}$/.test(id)) throw new Bad(404, "That commit isn't in this repository.");
  // What the file was called then, and before: its own history says (names from the repository's top).
  let now = prefix + f.rel,
    was: string | null = now;
  const hist = await git(
    root,
    ["log", "--follow", "-M", "--name-status", "-z", "--format=%x1e%H%x1f", "--", f.rel],
    "",
    15_000,
  );
  for (const block of hist.out.split("\x1e")) {
    const [h, names = ""] = block.split("\x1f");
    if (h !== id) continue;
    const e = namesOf(names.replace(/^[\0\n]+/, "")).pop();
    if (e) {
      now = e.path;
      was = e.git === "A" ? (e.from ?? null) : e.path;
    }
    break;
  }
  const out: GitShow = { path: f.rel, rev: id };
  const [a, b] = await Promise.all([
    git(root, ["show", `${id}:${now}`], "", 8000),
    was ? git(root, ["show", `${id}^:${was}`], "", 8000) : null,
  ]);
  const bad = (t: string) => t.includes("\0") || t.length > MAX_TEXT * 2;
  if ((a.ok && bad(a.out)) || (b?.ok && bad(b.out))) return { ...out, binary: true };
  // (The same line endings as the file here has, as with `head`.)
  let crlf = false;
  try {
    const st = fs.statSync(f.full);
    crlf = st.isFile() && st.size <= MAX_TEXT && fs.readFileSync(f.full).includes("\r\n");
  } catch {
    /* not here anymore */
  }
  const fit = (t: string) => (crlf && !t.includes("\r\n") ? t.replace(/\n/g, "\r\n") : t);
  if (a.ok) out.text = fit(a.out);
  if (b?.ok) out.before = fit(b.out);
  return out;
}

/** GET /api/code/commit: a commit's message in full, and the files it changed (those in the folder). */
async function commitInfo(root: string, query: URLSearchParams): Promise<GitCommitInfo> {
  const rev = revOf(query.get("rev")),
    prefix = await repoOf(root);
  if (prefix === null) throw new Bad(400, "This folder isn't a git repository.");
  const [meta, names] = await Promise.all([
    git(root, ["show", "-s", `--format=${COMMIT}%x1f%b`, `${rev}^{commit}`], "", 8000),
    git(
      root,
      ["diff-tree", "--no-commit-id", "--name-status", "-r", "-M", "-z", "--root", `${rev}^{commit}`],
      "",
      15_000,
    ),
  ]);
  if (!meta.ok) throw new Bad(404, "That commit isn't in this repository.");
  const changes = namesOf(names.out)
    .filter((c) => c.path.startsWith(prefix))
    .map((c) => ({ path: c.path.slice(prefix.length), git: c.git }));
  return {
    ...commitOf(meta.out),
    files: changes.length,
    body: meta.out.split("\x1f").slice(5).join("\x1f").trim(),
    changes,
  };
}

// ---- The tree and its files --------------------------------------------------------------------------------------------

/** One folder's entries: folders first, by name; with what's left out of the project and what git says. */
async function tree(root: string, dirRaw: string): Promise<TreeList & { more?: boolean }> {
  const dir = at(root, dirRaw, { top: true });
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(dir.full, { withFileTypes: true });
  } catch (e: any) {
    const p = plain(e);
    throw new Bad(p.status === 500 ? 400 : p.status, e?.code === "ENOTDIR" ? "That's a file, not a folder." : p.error);
  }
  let entries: TreeEntry[] = [];
  for (const d of names) {
    if (TEMP.test(d.name)) continue;
    entries.push({
      name: d.name,
      path: dir.rel ? `${dir.rel}/${d.name}` : d.name,
      dir: d.isDirectory() || (d.isSymbolicLink() && isDir(path.join(dir.full, d.name))),
    });
  }
  entries.sort((a, b) => Number(b.dir) - Number(a.dir) || byName.compare(a.name, b.name));
  const more = entries.length > MAX_ENTRIES;
  if (more) entries = entries.slice(0, MAX_ENTRIES);
  for (const e of entries)
    if (!e.dir) {
      try {
        e.size = fs.statSync(path.join(dir.full, e.name)).size;
      } catch {
        /* a broken link */
      }
    }

  if (dir.rel.split("/").some((s) => HEAVY.has(s))) for (const e of entries) e.ignored = true;
  else {
    for (const e of entries) if (e.dir && HEAVY.has(e.name)) e.ignored = true;
    const snap = await gitSnap(root);
    if (snap.state.repo) {
      const out = await ignoredOf(
        root,
        dir.rel,
        entries.filter((e) => !e.ignored).map((e) => e.path),
      );
      for (const e of entries) {
        if (e.ignored) continue;
        if (out.has(e.path)) {
          e.ignored = true;
          continue;
        }
        const m = e.dir ? (snap.dirs.has(e.path) ? "M" : undefined) : snap.marks.get(e.path);
        if (m) e.git = m;
      }
    }
  }
  const w = watches.get(fold(root));
  if (w) for (const e of entries) know(w, e.path, e.dir);
  return { dir: dir.rel, entries, ...(more ? { more } : {}) };
}

/** A file's text, as it is (line endings and a byte-order mark kept), and as git last committed it when that differs. */
async function readFile(root: string, raw: string): Promise<FileText> {
  const f = at(root, raw);
  const st = fs.statSync(f.full);
  if (st.isDirectory()) throw new Bad(400, "That's a folder, not a file.");
  const out: FileText = { path: f.rel, size: st.size, mtime: st.mtimeMs };
  if (st.size > MAX_TEXT) return { ...out, tooBig: true };
  const buf = fs.readFileSync(f.full);
  if (buf.subarray(0, 8192).includes(0)) return { ...out, binary: true };
  // (Not UTF-8, like an old Windows-1252 file: saving it from here would spoil it, so it counts as not text.)
  try {
    out.text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    return { ...out, binary: true };
  }
  const snap = await gitSnap(root);
  if (snap.state.repo && snap.marks.get(f.rel) === "M") {
    const r = await git(root, ["show", `HEAD:${snap.prefix}${f.rel}`], "", 8000);
    if (r.ok && r.out.length <= MAX_TEXT * 2 && !r.out.includes("\0")) {
      // (Git keeps "\n" where the file here has "\r\n", on Windows: the same line endings, so only real changes differ.)
      const head = out.text.includes("\r\n") && !r.out.includes("\r\n") ? r.out.replace(/\n/g, "\r\n") : r.out;
      if (head !== out.text) out.head = head;
    }
  }
  return out;
}

/** Saves a file: written beside it first, then put in its place, so nothing ever reads half of it. */
function save(root: string, b: any): { mtime: number } {
  const f = at(root, b?.path);
  if (typeof b?.text !== "string") throw new Bad(400, "Nothing to save.");
  const st = (() => {
    try {
      return fs.statSync(f.full);
    } catch {
      return null;
    }
  })();
  if (st?.isDirectory()) throw new Bad(400, "That's a folder, not a file.");
  if (st && typeof b.mtime === "number" && Math.abs(st.mtimeMs - b.mtime) > 1)
    throw new Bad(409, "The file changed on disk since it was opened.", { mtime: st.mtimeMs });
  const target = st ? fs.realpathSync(f.full) : f.full; // (a link in the folder to a file in it: the file is saved, the link stays)
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = path.join(
    path.dirname(target),
    `.${path.basename(target)}.am-${crypto.randomBytes(4).toString("hex")}.tmp`,
  );
  try {
    fs.writeFileSync(tmp, b.text, st && !WIN ? { mode: st.mode } : {});
    for (let tries = 0; ; tries++) {
      try {
        fs.renameSync(tmp, target);
        break;
      } catch (e: any) {
        if (!["EPERM", "EACCES", "EBUSY"].includes(e?.code)) throw e;
        // (Another program has it open, which stops the swap on Windows but not always writing into it.)
        if (tries >= 3) {
          fs.writeFileSync(target, b.text);
          break;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* renamed away */
    }
  }
  return { mtime: fs.statSync(target).mtimeMs };
}

/** A new, empty file (or folder), with the folders above it. */
function create(root: string, b: any) {
  const f = at(root, b?.path);
  if (lstat(f.full)) throw new Bad(409, "There's already something with that name.");
  if (b?.dir) fs.mkdirSync(f.full, { recursive: true });
  else {
    fs.mkdirSync(path.dirname(f.full), { recursive: true });
    fs.writeFileSync(f.full, "", { flag: "wx" });
  }
  return { ok: true, path: f.rel };
}

/** Renames or moves something within the folder. */
function rename(root: string, b: any) {
  const from = at(root, b?.from, { link: true }),
    to = at(root, b?.to, { link: true });
  if (!lstat(from.full)) throw new Bad(404, "That isn't there (anymore).");
  if (from.full === to.full) return { ok: true, path: to.rel };
  // (Only the capitals changed: on Windows the "other" name is the thing itself.)
  if (lstat(to.full) && !(WIN && fold(from.full) === fold(to.full)))
    throw new Bad(409, "There's already something with that name.");
  if (fold(from.full) !== fold(to.full) && within(from.full, to.full))
    throw new Bad(400, "A folder can't be moved into itself.");
  fs.mkdirSync(path.dirname(to.full), { recursive: true });
  fs.renameSync(from.full, to.full);
  return { ok: true, path: to.rel };
}

/** Shows a file or folder in the operating system's file manager (Windows Explorer, macOS Finder, Linux's file
 *  manager): the file is selected, or a folder itself is opened. Only what's inside the folder is asked for. */
async function reveal(root: string, b: any) {
  const f = at(root, b?.path);
  let st: fs.Stats;
  try {
    st = fs.statSync(f.full);
  } catch {
    throw new Bad(404, "That isn't there (anymore).");
  }
  if (WIN) {
    // (Started through PowerShell so the window shows even when the server has no console of its own: explorer
    // "select,<path>" selects a file and shows its folder; a folder is opened whole. The path goes through an
    // environment variable, so nothing in it can end the script.)
    const script = `$p = $env:AM_REVEAL
Start-Process explorer.exe -ArgumentList $(if (Test-Path -LiteralPath $p -PathType Container) { $p } else { "/select,$p" })`;
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { windowsHide: true, stdio: "ignore", env: { ...process.env, AM_REVEAL: f.full } },
    );
    child.on("error", () => {
      /* explorer isn't there: nothing more to do */
    });
    child.unref();
  } else if (process.platform === "darwin") {
    // (Finder has no select flag: `open -R` shows the folder the item is in and selects it; a folder opens itself.)
    const child = spawn("open", st.isDirectory() ? [f.full] : ["-R", f.full], { stdio: "ignore" });
    child.on("error", () => {
      /* no Finder: nothing more to do */
    });
    child.unref();
  } else {
    // (Linux and the rest: xdg-open opens the file's folder and selects the file where the file manager can.)
    const child = spawn("xdg-open", [st.isDirectory() ? f.full : path.dirname(f.full)], { stdio: "ignore" });
    child.on("error", () => {
      /* no file manager: nothing more to do */
    });
    child.unref();
  }
  return { ok: true, path: f.rel };
}

/** Moves a file or folder to the Recycle Bin (Windows), without a window or a question; false when that didn't work. */
function recycle(full: string): Promise<boolean> {
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -Namespace Am -Name Bin -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; public bool aborted; public IntPtr names; public string title; }
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SHFileOperation(ref Op op);
'@
$op = New-Object 'Am.Bin+Op'
$op.func = 3; $op.from = $env:AM_RECYCLE + [char]0; $op.flags = 0x454
$r = [Am.Bin]::SHFileOperation([ref]$op)
if ($r -ne 0 -or $op.aborted) { exit 1 }`;
  return new Promise((done) => {
    // (0x454: to the bin, no questions, no progress window, no error window.)
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { windowsHide: true, timeout: 20_000, stdio: "ignore", env: { ...process.env, AM_RECYCLE: full } },
    );
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0 && !lstat(full)));
  });
}

/** Removes a file or folder: to the Recycle Bin on Windows, for good elsewhere (and when the bin won't take it). A link
 *  or junction is only itself removed, never what it points to. */
async function remove(root: string, b: any) {
  const f = at(root, b?.path, { link: true });
  const st = lstat(f.full);
  if (!st) throw new Bad(404, "That isn't there (anymore).");
  if (st.isSymbolicLink()) {
    try {
      fs.unlinkSync(f.full);
    } catch {
      fs.rmdirSync(f.full);
    }
    return { ok: true, recycled: false };
  }
  if (WIN && (await recycle(f.full))) return { ok: true, recycled: true };
  if (lstat(f.full)) fs.rmSync(f.full, { recursive: true, force: true, maxRetries: 2 });
  return { ok: true, recycled: false };
}

// ---- Watching ----------------------------------------------------------------------------------------------------------

/** One watched folder, for all the pages that have it open. `pending`: paths that changed and aren't told yet (true:
 *  something came, went or was renamed there, not just written). `known`: what's been seen to exist (true: a folder),
 *  which tells a new file from one that was replaced, and a removed folder from a removed file. */
interface Watch {
  root: string;
  fsw: fs.FSWatcher;
  above?: fs.FSWatcher;
  pages: Set<http.ServerResponse>;
  pending: Map<string, boolean>;
  timer?: NodeJS.Timeout;
  known: Map<string, boolean>;
  gitTimer?: NodeJS.Timeout;
  gitSure: boolean;
  gitSig: string;
}
const watches = new Map<string, Watch>();

function know(w: Watch, rel: string, dir: boolean) {
  if (w.known.size > 100_000) w.known.clear();
  w.known.set(fold(rel), dir);
}
function tell(w: Watch, ev: WatchEvent) {
  for (const res of w.pages) {
    try {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    } catch {
      w.pages.delete(res);
    }
  }
}

/** Asks git again, a moment after the last change, and says so when its state differs (`sure`: .git itself changed,
 *  a commit or a checkout, so it's said either way). */
function gitSoon(w: Watch, sure: boolean) {
  w.gitSure ||= sure;
  if (w.gitTimer) return;
  w.gitTimer = setTimeout(async () => {
    w.gitTimer = undefined;
    const say = w.gitSure;
    w.gitSure = false;
    snaps.delete(fold(w.root));
    const sig = JSON.stringify((await gitSnap(w.root)).state);
    if ((say || sig !== w.gitSig) && watches.get(fold(w.root)) === w) tell(w, { type: "git" });
    w.gitSig = sig;
  }, 200);
}

/** Something happened at `file` (as fs.watch names it, relative to the folder). */
function noticed(w: Watch, type: string, file: string | null) {
  if (!file) return;
  const rel = slashes(file),
    parts = rel.split("/");
  if (TEMP.test(rel)) return;
  if (parts[0] === ".git" && parts.length > 1) {
    // (Objects come and go with everything git does; a lock is a write that isn't done.)
    if (parts[1] !== "objects" && !rel.endsWith(".lock")) gitSoon(w, true);
    return;
  }
  const heavy = parts.findIndex((s) => HEAVY.has(s));
  if (heavy >= 0 && heavy < parts.length - 1) return;
  w.pending.set(rel, w.pending.get(rel) || type === "rename");
  w.timer ||= setTimeout(() => {
    w.timer = undefined;
    void flush(w);
  }, 80);
}

/** Tells the pages what changed since the last time: per path, whether it's there now says what happened. */
async function flush(w: Watch) {
  const batch = [...w.pending];
  w.pending.clear();
  const stats = await Promise.all(
    batch.map(([rel]) =>
      fs.promises.stat(path.join(w.root, rel)).catch(() => fs.promises.lstat(path.join(w.root, rel)).catch(() => null)),
    ),
  );
  if (watches.get(fold(w.root)) !== w) return;
  batch.forEach(([rel, moved], i) => {
    const st = stats[i],
      k = fold(rel);
    if (rel === ".git") repos.delete(fold(w.root));
    if (rel === ".gitignore" || rel.endsWith("/.gitignore")) forgetIgnores(w.root);
    if (st) {
      const dir = st.isDirectory(),
        kind = moved && !w.known.has(k) ? "add" : "change";
      know(w, rel, dir);
      if (dir && kind === "change") return; // (what changed in a folder is told by its entries)
      tell(w, { type: "change", path: rel, kind, dir });
    } else {
      const dir = w.known.get(k) ?? false;
      w.known.delete(k);
      if (dir) for (const other of w.known.keys()) if (other.startsWith(k + "/")) w.known.delete(other);
      tell(w, { type: "change", path: rel, kind: "remove", dir });
    }
  });
  gitSoon(w, false);
}

function unwatch(w: Watch) {
  if (watches.get(fold(w.root)) === w) watches.delete(fold(w.root));
  clearTimeout(w.timer);
  clearTimeout(w.gitTimer);
  try {
    w.fsw.close();
  } catch {
    /* closed */
  }
  try {
    w.above?.close();
  } catch {
    /* closed */
  }
  for (const res of w.pages) {
    try {
      res.end();
    } catch {
      /* gone */
    }
  }
  w.pages.clear();
  snaps.delete(fold(w.root));
}

/** The watcher of a folder: the one there is, or a new one. */
function watchOf(root: string): Watch {
  const k = fold(root),
    had = watches.get(k);
  if (had) return had;
  const w: Watch = {
    root,
    fsw: fs.watch(root, { recursive: true }),
    pages: new Set(),
    pending: new Map(),
    known: new Map(),
    gitSure: false,
    gitSig: "",
  };
  w.fsw.on("change", (type, file) => noticed(w, type, typeof file === "string" ? file : (file?.toString() ?? null)));
  w.fsw.on("error", () => unwatch(w)); // the folder went away
  watches.set(k, w);
  snaps.delete(k);
  void gitSnap(root).then(async (s) => {
    w.gitSig ||= JSON.stringify(s.state);
    // A folder inside a repository: its .git lies above it, so commits are seen by watching that one too.
    if (!s.state.repo || !s.prefix || watches.get(k) !== w) return;
    const top = (await git(root, ["rev-parse", "--absolute-git-dir"], "", 5000)).out.trim();
    if (!top || !isDir(top) || watches.get(k) !== w) return;
    try {
      w.above = fs.watch(top, (_type, file) => {
        const name = String(file || "");
        if (name && !name.endsWith(".lock")) gitSoon(w, true);
      });
      w.above.on("error", () => {
        /* it went away */
      });
    } catch {
      /* can't be watched */
    }
  });
  return w;
}

/** GET /api/code/watch: {type:"ready"}, then each change as it happens. */
function watchEvents(root: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const w = watchOf(root);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(`data: ${JSON.stringify({ type: "ready" } satisfies WatchEvent)}\n\n`);
  w.pages.add(res);
  const beat = setInterval(() => {
    try {
      res.write(": beat\n\n");
    } catch {
      /* gone */
    }
  }, 20_000);
  req.on("close", () => {
    clearInterval(beat);
    w.pages.delete(res);
    if (!w.pages.size) unwatch(w);
  });
}

// ---- Previews ----------------------------------------------------------------------------------------------------------

/** What a file is served as, by its ending. Anything else is just bytes (never guessed at by the browser). */
const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  m4a: "audio/mp4",
  flac: "audio/flac",
  opus: "audio/ogg",
};
/** And what a previewed site's own files are served as, besides those. */
const SITE_TYPES: Record<string, string> = {
  ...TYPES,
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  webmanifest: "application/manifest+json",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  wasm: "application/wasm",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
};
const MAX_RAW = 50 * 1024 * 1024;

/** Sends a file's bytes (or the part a `Range` asks for, which is how a video is skipped through). `policy`: what the
 *  browser may let it do when it's opened as a page of its own. */
function sendFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  full: string,
  types: Record<string, string>,
  policy: string,
) {
  const st = fs.statSync(full);
  if (!st.isFile()) throw new Bad(400, "That's a folder, not a file.");
  if (st.size > MAX_RAW) throw new Bad(413, "That file is too big to show here.");
  const type = types[path.extname(full).slice(1).toLowerCase()] || "application/octet-stream";
  const head: Record<string, string | number> = {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
  };
  // (A PDF is shown by the browser's own reader, which won't start in a sandbox; it can't run anything of this origin.)
  if (type !== "application/pdf") head["Content-Security-Policy"] = policy;
  // (A sandboxed preview has no origin of its own: its module scripts, fetch and fonts are only given to it with this.
  // It names the page's own "null" origin, so an ordinary web page elsewhere still can't read the files.)
  if (req.headers.origin === "null") head["Access-Control-Allow-Origin"] = "null";
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  let start = 0,
    end = st.size - 1,
    status = 200;
  if (m && (m[1] || m[2]) && st.size) {
    if (m[1]) {
      start = Number(m[1]);
      if (m[2]) end = Math.min(end, Number(m[2]));
    } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${st.size}` });
      res.end();
      return;
    }
    status = 206;
    head["Content-Range"] = `bytes ${start}-${end}/${st.size}`;
  }
  head["Content-Length"] = st.size ? end - start + 1 : 0;
  res.writeHead(status, head);
  if (req.method === "HEAD" || !st.size) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(full, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/** Folders shown as a site (an HTML preview): a name nobody can guess → the folder. Only while the server runs. */
const sites = new Map<string, string>();
/** POST /api/code/site: the address a folder's pages are served under. The name is made from the folder and a secret
 *  of this computer's, so it stays the same when the server starts again (an open preview keeps working). */
let siteKey: Buffer | null = null;
function site(root: string): { base: string } {
  if (!siteKey) {
    const file = path.join(DATA, "code", "site.key");
    try {
      siteKey = fs.readFileSync(file);
    } catch {
      /* none yet */
    }
    if (!siteKey || siteKey.length < 32) {
      siteKey = crypto.randomBytes(32);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, siteKey);
      } catch {
        /* this run only */
      }
    }
  }
  const token = crypto.createHmac("sha256", siteKey).update(fold(root)).digest("hex").slice(0, 32);
  if (!sites.has(token) && sites.size >= 64) sites.delete(sites.keys().next().value!);
  sites.set(token, root);
  return { base: `/api/code/site/${token}/` };
}
/** GET /api/code/site/<token>/<path>: a file of that folder (a folder's index.html). The page may run scripts but is
 *  kept in a sandbox: an origin of its own, so it can't read anything of Archmarshal's. */
function siteFile(rest: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const cut = rest.indexOf("/"),
    token = cut < 0 ? rest : rest.slice(0, cut),
    root = sites.get(token);
  if (!root || !isDir(root)) throw new Bad(404, "This preview isn't there anymore. Open it again.");
  let rel: string;
  try {
    rel = decodeURIComponent(cut < 0 ? "" : rest.slice(cut + 1));
  } catch {
    throw new Bad(400, "Say which path.");
  }
  // (An absolute path, or one with a drive, is never a page of the site.)
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Bad(400, "That path is outside the folder.");
  const f = at(root, rel, { top: true });
  let full = f.full;
  if (isDir(full)) {
    // (Without the slash at its end, the page's own links would be read against the folder above.)
    if (cut < 0 || (rel && !rel.endsWith("/"))) {
      res.writeHead(302, {
        Location: `/api/code/site/${token}/${f.rel ? f.rel.split("/").map(encodeURIComponent).join("/") + "/" : ""}`,
        "Cache-Control": "no-store",
      });
      res.end();
      return;
    }
    full = path.join(full, "index.html");
  }
  if (!fs.existsSync(full)) throw new Bad(404, "There's no such page in this folder.");
  sendFile(req, res, full, SITE_TYPES, "sandbox allow-scripts allow-forms allow-popups");
}

// ---- The folders used lately -------------------------------------------------------------------------------------------

const RECENT_FILE = path.join(DATA, "code", "folders.json");
function readRecent(): string[] {
  try {
    const list = JSON.parse(fs.readFileSync(RECENT_FILE, "utf8"));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && !!x) : [];
  } catch {
    return [];
  }
}
/** A folder was used for code mode: it goes to the top of the recent ones. */
export function usedFolder(folder: string) {
  if (typeof folder !== "string" || !path.isAbsolute(folder)) return;
  const full = path.resolve(folder);
  const list = [full, ...readRecent().filter((f) => fold(f) !== fold(full))].slice(0, 8);
  try {
    fs.mkdirSync(path.dirname(RECENT_FILE), { recursive: true });
    fs.writeFileSync(RECENT_FILE, JSON.stringify(list, null, 2));
  } catch {
    /* next time */
  }
}
/** The last folders used, newest first: those that are still there. */
export function recentFolders(): string[] {
  return readRecent().filter(isDir).slice(0, 8);
}

// ---- The routes --------------------------------------------------------------------------------------------------------

/** Everything under /api/code/ that is about the folder (places, folders, tree, file, new, rename, delete, git, watch). False: not one of them. */
export async function handleWorkspace(
  method: string,
  p: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const route = `${method} ${p.slice("/api/code/".length)}`;
  try {
    switch (route) {
      case "GET places":
        reply(200, places());
        break;
      case "GET folders":
        reply(200, folders(query.get("path"), query.get("files") === "1"));
        break;
      case "POST mkdir":
        reply(200, mkdir(body));
        break;
      case "GET log":
        reply(200, await log(rootOf(query.get("root")), query));
        break;
      case "GET show":
        reply(200, await show(rootOf(query.get("root")), query));
        break;
      case "GET commit":
        reply(200, await commitInfo(rootOf(query.get("root")), query));
        break;
      case "GET tree":
        reply(200, await tree(rootOf(query.get("root")), query.get("dir") || ""));
        break;
      case "GET file":
        reply(200, await readFile(rootOf(query.get("root")), query.get("path") ?? ""));
        break;
      case "PUT file":
        reply(200, save(rootOf(body?.root), body));
        break;
      case "POST new":
        reply(200, create(rootOf(body?.root), body));
        break;
      case "POST rename":
        reply(200, rename(rootOf(body?.root), body));
        break;
      case "POST delete":
        reply(200, await remove(rootOf(body?.root), body));
        break;
      case "POST explorer":
        reply(200, await reveal(rootOf(body?.root), body));
        break;
      case "GET git":
        reply(200, (await gitSnap(rootOf(query.get("root")))).state);
        break;
      case "GET watch":
        watchEvents(rootOf(query.get("root")), req, res);
        break;
      case "GET raw":
      case "HEAD raw": {
        const root = rootOf(query.get("root"));
        sendFile(req, res, at(root, query.get("path") ?? "").full, TYPES, "sandbox");
        break;
      }
      case "POST site":
        reply(200, site(rootOf(body?.root)));
        break;
      default:
        if ((method !== "GET" && method !== "HEAD") || !route.slice(method.length + 1).startsWith("site/"))
          return false;
        siteFile(route.slice(method.length + 6), req, res);
    }
  } catch (e) {
    if (res.headersSent) {
      res.end();
      return true;
    }
    if (e instanceof Bad) reply(e.status, { error: e.message, ...e.more });
    else {
      const w = plain(e);
      reply(w.status, { error: w.error });
    }
  }
  return true;
}
