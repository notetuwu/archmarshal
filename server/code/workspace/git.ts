// What git says of the folder (its branch and changed files, what it ignores), run hidden and remembered a moment.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { GitState } from "../../../shared/code";
import { type Mark, MAX_GIT_OUT, byName, fold } from "./common";
import { watches } from "./watch";

// ---- Git ---------------------------------------------------------------------------------------------------------------

let gitMissingUntil = 0;
/** Runs git in a folder, hidden, and gives what it printed (UTF-8). It never takes git's own locks, so asking for the
 *  state doesn't itself change .git (which the watcher would see as a change). */
export function git(root: string, args: string[], input = "", timeout = 10_000): Promise<{ ok: boolean; out: string }> {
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
export const repos = new Map<string, { prefix: string | null; at: number }>();
export async function repoOf(root: string): Promise<string | null> {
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
export const snaps = new Map<string, { at: number; snap: Promise<Snap> }>();

/** The state, asked of git at most every 2 seconds; while the folder is watched, only after something changed in it. */
export function gitSnap(root: string): Promise<Snap> {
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
export async function ignoredOf(root: string, dir: string, paths: string[]): Promise<Set<string>> {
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
export function forgetIgnores(root: string) {
  const pre = `${fold(root)}\n`;
  for (const k of ignores.keys()) if (k.startsWith(pre)) ignores.delete(k);
}
