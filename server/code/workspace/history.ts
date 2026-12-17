// Git's history of the folder: a file's commits, a file as it was in one, and what a commit changed.
import fs from "node:fs";
import type { GitCommit, GitCommitInfo, GitLog, GitShow } from "../../../shared/code";
import { type Mark, MAX_TEXT, Bad } from "./common";
import { at } from "./inside";
import { git, repoOf } from "./git";

/** Whether a text file's first lines end in "\r\n" (read only the start, not all of it). */
async function startsWithCrlf(full: string): Promise<boolean> {
  const h = await fs.promises.open(full, "r").catch(() => null);
  if (!h) return false; // (not here anymore)
  try {
    const st = await h.stat();
    if (!st.isFile() || st.size > MAX_TEXT) return false;
    const buf = Buffer.alloc(Math.min(st.size, 65_536)),
      { bytesRead } = await h.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead).includes("\r\n");
  } catch {
    return false;
  } finally {
    await h.close().catch(() => {});
  }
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
export async function log(root: string, query: URLSearchParams): Promise<GitLog> {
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
export async function show(root: string, query: URLSearchParams): Promise<GitShow> {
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
  // (The same line endings as the file here has, as with `head`: its start says which.)
  const crlf = await startsWithCrlf(f.full);
  const fit = (t: string) => (crlf && !t.includes("\r\n") ? t.replace(/\n/g, "\r\n") : t);
  if (a.ok) out.text = fit(a.out);
  if (b?.ok) out.before = fit(b.out);
  return out;
}

/** GET /api/code/commit: a commit's message in full, and the files it changed (those in the folder). */
export async function commitInfo(root: string, query: URLSearchParams): Promise<GitCommitInfo> {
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
