// Search in all files of the code view's folders (the side bar's Search tab, src/code/side/SearchPanel.tsx):
//   POST /api/code/x/search         {id, roots, query, matchCase, wholeWord, regex, include, exclude, open, fresh}  →  Found
//   POST /api/code/x/search/cancel  {id}
// It goes through the files git knows or would add (so what .gitignore names is left out; without a repository the
// folder is walked), without the heavy folders, binary files and big ones, line by line, and stops at MAX_MATCHES.
// The files are read and matched in a thread of the search's own, which is ended when the search is cancelled or
// takes too long: a pattern that never comes to an end can't hold up the server.
// A search has the page's `id`: a newer one with the same id, or a cancel, ends the one under way (a handler here
// doesn't see the request itself, so the page says when it has stopped waiting). `open` holds the text of files open
// in the editor, which are searched as they are there instead of as they are on disk.
// The matching itself (how the pattern is made, and that a match never spans lines) is the same as in
// src/code/side/search-core.ts, which replaces: change both together.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { Worker } from "node:worker_threads";

type Reply = (status: number, body: unknown) => void;

/** One match: its line and columns (from 1; `endCol` is just past it), and the line cut around it: `text`, in which
 *  the match starts at `at` and is `len` long (`cut`: something other than blanks was left off the front). */
interface Match {
  line: number;
  col: number;
  endCol: number;
  text: string;
  at: number;
  len: number;
  cut?: boolean;
}
interface FoundFile {
  root: number;
  path: string;
  matches: Match[];
}
interface Found {
  files: FoundFile[];
  count: number;
  /** Why it stopped early: too many matches, or it took too long. */ more?: "many" | "slow";
  /** Files looked into. */ looked: number;
  cancelled?: boolean;
}

const WIN = process.platform === "win32";
/** The same folders server/code/workspace.ts dims in the tree: what was fetched or built, not the project. */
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
/** Kinds of file that are never text: not even opened. */
const NOT_TEXT =
  /\.(png|jpe?g|gif|webp|ico|bmp|avif|tiff?|psd|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|exe|dll|so|dylib|bin|dat|class|o|obj|pyc|wasm|woff2?|ttf|otf|eot|mp[34]|m4a|wav|ogg|flac|mov|avi|mkv|webm|sqlite3?|db|gguf|safetensors|onnx|node|map)$/i;
const MAX_MATCHES = 2000,
  MAX_FILE = 1024 * 1024,
  MAX_LINE = 20_000,
  MAX_FILES = 60_000,
  MAX_MS = 15_000,
  AT_ONCE = 64;
const BEFORE = 24,
  AFTER = 160,
  MAX_SHOWN = 200;

class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const fold = (p: string) => (WIN ? p.toLowerCase() : p);
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** The folder a search is in: an absolute path to one that exists (as workspace.ts asks of every request). */
function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  try {
    if (!fs.statSync(root).isDirectory()) throw 0;
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  return root;
}

// ---- What to look for ------------------------------------------------------------------------------------------------

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The pattern for one line: every match in it, in order. A whole word asks for a word's edge only at an end of
 *  plain text that is a letter or digit ("foo();" is found before a space too). */
function patternOf(b: any): RegExp {
  const q = String(b?.query ?? "");
  let src = b?.regex ? q : escape(q);
  if (b?.wholeWord)
    src = `${b?.regex || /^\w/.test(q) ? "\\b" : ""}(?:${src})${b?.regex || /\w$/.test(q) ? "\\b" : ""}`;
  try {
    return new RegExp(src, b?.matchCase ? "g" : "gi");
  } catch (e) {
    throw new Bad(
      400,
      `That isn't a regular expression: ${String((e as Error).message).replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, "")}`,
    );
  }
}

/** Globs, separated by commas ("src, *.ts, !x" is not a thing: leaving out is its own field), as one test of a path.
 *  A name without a slash is a file or folder of that name anywhere ("*.ts", "tests"); with a slash, that stretch of
 *  the path anywhere ("src/code"); with "./" in front, from the top of the folder. A folder means all that's in it. */
export function globsOf(raw: unknown): ((rel: string) => boolean) | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const parts: string[] = [];
  let depth = 0,
    cur = "";
  for (const ch of raw) {
    if (ch === "{") depth++;
    if (ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && !depth) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  const tests: RegExp[] = [];
  for (let g of parts) {
    g = g.trim().replace(/\\/g, "/");
    if (!g) continue;
    const top = /^\.?\//.test(g);
    g = g.replace(/^\.?\/+/, "").replace(/\/+$/, "");
    if (!g) continue;
    let out = "";
    for (let i = 0; i < g.length; i++) {
      const ch = g[i];
      if (ch === "*") {
        if (g[i + 1] === "*") {
          i++;
          if (g[i + 1] === "/") {
            i++;
            out += "(?:.*/)?";
          } else out += ".*";
        } else out += "[^/]*";
      } else if (ch === "?") out += "[^/]";
      else if (ch === "{") {
        const end = g.indexOf("}", i);
        if (end > i) {
          out += `(?:${g
            .slice(i + 1, end)
            .split(",")
            .map((s) => escape(s.trim()).replace(/\\\*/g, "[^/]*"))
            .join("|")})`;
          i = end;
        } else out += "\\{";
      } else out += escape(ch);
    }
    try {
      tests.push(new RegExp(`${top ? "^" : "(?:^|/)"}${out}(?:/|$)`, "i"));
    } catch {
      /* not a pattern: left out */
    }
  }
  return tests.length ? (rel) => tests.some((t) => t.test(rel)) : null;
}

// ---- Which files -----------------------------------------------------------------------------------------------------

/** A search under way: `kill` ends git's listing, `end` the thread that looks into the files. */
interface Job {
  cancelled: boolean;
  kill?: () => void;
  end?: () => void;
}
const jobs = new Map<string, Job>();
const stop = (job: Job) => {
  job.cancelled = true;
  job.kill?.();
  job.end?.();
};

/** The folder's files as git sees them: tracked, and new ones it wouldn't ignore (null: no repository, or no git). */
function gitFiles(root: string, job: Job): Promise<string[] | null> {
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
        "--cached",
        "--others",
        "--exclude-standard",
        "-z",
      ],
      { windowsHide: true, timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    job.kill = () => {
      try {
        child.kill();
      } catch {
        /* gone */
      }
    };
    child.on("error", () => done(null));
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 48e6) {
        over = true;
        child.kill();
      } else chunks.push(c);
    });
    child.on("close", (code) => {
      job.kill = undefined;
      done(code === 0 && !over ? Buffer.concat(chunks).toString("utf8").split("\0").filter(Boolean) : null);
    });
  });
}

/** The folder's files when git can't say: everything under it but the heavy folders. Links aren't followed. */
async function walk(root: string, job: Job): Promise<string[]> {
  const out: string[] = [],
    todo = [""];
  while (todo.length && out.length < MAX_FILES && !job.cancelled) {
    const dir = todo.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? 1 : -1));
    const files: string[] = [];
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!HEAVY.has(e.name)) todo.push(rel);
      } else if (e.isFile()) files.push(rel);
    }
    out.push(...files.reverse());
  }
  return out;
}

/** A folder's list is kept for a few seconds, so typing on doesn't ask git again for every word (`fresh`: files came
 *  or went, so it's asked again). */
const lists = new Map<string, { at: number; files: string[] }>();
async function filesOf(root: string, job: Job, fresh: boolean): Promise<string[]> {
  const k = fold(root),
    had = lists.get(k);
  if (!fresh && had && Date.now() - had.at < 8000) return had.files;
  const files = (await gitFiles(root, job)) ?? (await walk(root, job));
  if (job.cancelled) return [];
  if (lists.size > 40) lists.clear();
  lists.set(k, { at: Date.now(), files });
  return files;
}

// ---- Looking ---------------------------------------------------------------------------------------------------------

/** What a search's thread runs (plain JavaScript, so it starts the same under tsx and when built). The files are read
 *  and matched there, not here: the server goes on answering everybody else meanwhile, and a regular expression that
 *  never comes to an end ("(a+)+$" on a long line) is ended with its thread. It's handed files a batch at a time
 *  ({n, files: [{full, text?}], room}) and answers each with the files' matches in the same order (null: not a file to
 *  search; missing: there was no room left to look).
 *  Plain text is found in the whole file and then matched in its line; a regular expression is tried on each line by
 *  itself, so that "^" and "$" mean the line's ends (with "\r\n" too) and nothing found reaches past a line. */
const THREAD = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs");
const { source, flags, byLine, bytes, MAX_FILE, MAX_LINE, BEFORE, AFTER, MAX_SHOWN } = workerData;
const re = new RegExp(source, flags), all = new RegExp(source, flags);
const needle = bytes ? Buffer.from(bytes, "utf8") : null;

function inLine(s, line, out, room) {
  const lead = s.length - s.trimStart().length;
  re.lastIndex = 0;
  for (let k = re.exec(s); k && out.length < room; k = re.exec(s)) {
    if (!k[0]) { re.lastIndex++; continue; }
    const start = Math.max(Math.min(lead, k.index), k.index - BEFORE);
    const shown = s.slice(start, k.index + Math.min(k[0].length, MAX_SHOWN) + AFTER);
    const m = { line, col: k.index + 1, endCol: k.index + k[0].length + 1, text: shown, at: k.index - start, len: Math.min(k[0].length, shown.length - (k.index - start)) };
    if (start > lead) m.cut = true;
    out.push(m);
  }
}
function matchesIn(text, room) {
  const out = [];
  let from = 0, line = 1;
  if (byLine) {
    for (; from <= text.length && out.length < room; line++) {
      let to = text.indexOf("\n", from);
      if (to < 0) to = text.length;
      const end = to > from && text.charCodeAt(to - 1) === 13 ? to - 1 : to;
      if (end > from && end - from <= MAX_LINE) inLine(text.slice(from, end), line, out, room);
      from = to + 1;
    }
    return out;
  }
  let pos = 0, counted = 0;
  while (pos <= text.length && out.length < room) {
    all.lastIndex = pos;
    const m = all.exec(text);
    if (!m) break;
    from = text.lastIndexOf("\n", m.index - 1) + 1;
    let to = text.indexOf("\n", m.index);
    if (to < 0) to = text.length;
    for (let i = text.indexOf("\n", counted); i >= 0 && i < from; i = text.indexOf("\n", i + 1)) line++;
    counted = from;
    const end = to > from && text.charCodeAt(to - 1) === 13 ? to - 1 : to;
    if (end - from <= MAX_LINE) inLine(text.slice(from, end), line, out, room);
    pos = to + 1;
  }
  return out;
}
function one(f, room) {
  let text = f.text;
  if (text === undefined) {
    try {
      const st = fs.lstatSync(f.full);
      if (!st.isFile() || st.size > MAX_FILE || !st.size) return null;
      const buf = fs.readFileSync(f.full);
      if (buf.subarray(0, 8192).includes(0) || (needle && !buf.includes(needle))) return [];
      text = buf.toString("utf8");
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    } catch { return null; }
  } else if (text.length > MAX_FILE * 2) return null;
  return matchesIn(text, room);
}
parentPort.on("message", (m) => {
  const got = [];
  let room = m.room;
  for (const f of m.files) {
    if (room <= 0) break;
    const r = one(f, room);
    got.push(r);
    if (r) room -= r.length;
  }
  parentPort.postMessage({ n: m.n, got });
});
`;

/** A search's thread: `look` hands it a batch of files and waits for their matches (null: the thread is gone, because
 *  it was ended or fell over). */
function looker(re: RegExp, byLine: boolean, bytes: string | null) {
  // (`bytes`: plain text with capitals as typed is looked for in a file's bytes before anything is made of them.)
  const worker = new Worker(THREAD, {
    eval: true,
    workerData: { source: re.source, flags: re.flags, byLine, bytes, MAX_FILE, MAX_LINE, BEFORE, AFTER, MAX_SHOWN },
  });
  const waiting = new Map<number, (got: (Match[] | null)[] | null) => void>();
  let n = 0,
    gone = false;
  const over = () => {
    gone = true;
    for (const w of waiting.values()) w(null);
    waiting.clear();
  };
  worker.on("message", (m: { n: number; got: (Match[] | null)[] }) => {
    waiting.get(m.n)?.(m.got);
    waiting.delete(m.n);
  });
  worker.on("error", over);
  worker.on("exit", over);
  return {
    look: (files: { full: string; text?: string }[], room: number) =>
      new Promise<(Match[] | null)[] | null>((done) => {
        if (gone) return done(null);
        waiting.set(++n, done);
        worker.postMessage({ n, files, room });
      }),
    end: () => {
      if (!gone) worker.terminate().catch(() => {});
    },
  };
}

async function search(b: any, job: Job): Promise<Found> {
  const out: Found = { files: [], count: 0, looked: 0 };
  if (typeof b?.query !== "string" || !b.query) return out;
  if (b.query.length > 2000) throw new Bad(400, "That's too long to search for.");
  const roots = (Array.isArray(b.roots) ? b.roots : []).slice(0, 20).map(rootOf);
  if (!roots.length) throw new Bad(400, "Say which folder: its full path.");
  const re = patternOf(b);
  const include = globsOf(b.include),
    exclude = globsOf(b.exclude);
  const open = new Map<string, string>();
  for (const o of Array.isArray(b.open) ? b.open.slice(0, 400) : [])
    if (typeof o?.path === "string" && typeof o.text === "string" && Number.isInteger(o.root))
      open.set(`${o.root}\n${fold(o.path)}`, o.text);
  // The thread starts while the files are listed (it takes a moment to start).
  const thread = looker(re, !!b.regex, !b.regex && b.matchCase ? b.query : null);
  job.end = thread.end;
  const late = setTimeout(thread.end, MAX_MS);

  try {
    for (let r = 0; r < roots.length && !out.more && !job.cancelled; r++) {
      const root = roots[r];
      let real: string;
      try {
        real = fs.realpathSync(root);
      } catch {
        continue;
      }
      // A folder that is a link or junction to somewhere outside isn't gone into (asked once per folder).
      const dirs = new Map<string, boolean>();
      const inside = (dir: string): boolean => {
        let ok = dirs.get(dir);
        if (ok === undefined) {
          try {
            ok = within(real, fs.realpathSync(path.join(root, dir)));
          } catch {
            ok = false;
          }
          dirs.set(dir, ok);
        }
        return ok;
      };
      const files: { rel: string; full: string; text?: string }[] = [];
      for (const f of await filesOf(root, job, !!b.fresh)) {
        if (f.includes("\0") || path.isAbsolute(f)) continue;
        if (f.split("/").some((s) => s === ".." || HEAVY.has(s)) || NOT_TEXT.test(f)) continue;
        if ((include && !include(f)) || (exclude && exclude(f))) continue;
        const full = path.resolve(root, f);
        if (!within(root, full) || !inside(path.dirname(f))) continue;
        files.push({ rel: f, full, text: open.get(`${r}\n${fold(f)}`) });
      }
      if (job.cancelled) break;
      for (let i = 0; i < files.length && !job.cancelled; i += AT_ONCE) {
        const batch = files.slice(i, i + AT_ONCE);
        // (One more than fits is asked for, to know that there was more.)
        const got = await thread.look(
          batch.map((f) => ({ full: f.full, text: f.text })),
          MAX_MATCHES - out.count + 1,
        );
        if (!got) {
          if (!job.cancelled) out.more = "slow";
          break;
        }
        for (let j = 0; j < got.length; j++) {
          let m = got[j];
          if (m) out.looked++;
          if (!m?.length || out.more) continue;
          if (out.count + m.length > MAX_MATCHES) {
            m = m.slice(0, MAX_MATCHES - out.count);
            out.more = "many";
          }
          if (m.length) {
            out.files.push({ root: r, path: batch[j].rel, matches: m });
            out.count += m.length;
          }
        }
        if (out.more) break;
      }
    }
  } finally {
    clearTimeout(late);
    job.end = undefined;
    thread.end();
  }
  return out;
}

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "POST") return false;
  const id = typeof body?.id === "string" ? body.id.slice(0, 80) : "";
  if (rest === "/cancel") {
    const job = jobs.get(id);
    if (job) stop(job);
    reply(200, { ok: true });
    return true;
  }
  if (rest) return false;
  const job: Job = { cancelled: false };
  if (id) {
    const old = jobs.get(id);
    if (old) stop(old);
    jobs.set(id, job);
  }
  try {
    const found = await search(body, job);
    reply(200, job.cancelled ? { files: [], count: 0, looked: 0, cancelled: true } : found);
  } catch (e) {
    if (e instanceof Bad) reply(e.status, { error: e.message });
    else throw e;
  } finally {
    if (id && jobs.get(id) === job) jobs.delete(id);
  }
  return true;
}
