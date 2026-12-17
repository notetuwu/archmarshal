// What the Source control tab reads and does in a repository, as VS Code's Source Control view does it (the older
// reading endpoints, a file's history and a commit's files, are in server/code/workspace.ts). Reached as
// /api/code/x/gitdo/<what> (server/code/extras.ts); every POST takes { root, … }:
//   GET  status?root=                 the branch, its upstream and ahead/behind, staged / changed / conflicted files
//   GET  branches?root=               local and remote branches, tags
//   GET  graph?root=&all=&skip=&limit= commits with their parents and refs, for the graph
//   GET  files?root=&rev=             the files a commit changed (a merge: against its first parent)
//   POST stage, unstage {paths | all} POST discard {paths, untracked} | {all, untracked}
//   POST commit {message, amend}      what's staged; with nothing staged, every change (smart commit)
//   POST push, pull, fetch, sync      with the person's own credentials; git never asks (it can't be answered here)
//   POST message {model}              a message for what would be committed, written by that model → {message}
//   POST review {id, model}, review-stop {id}   that model reviews what would be committed → GitReview
//   POST blame {path, text}           who last changed each line of the file, whose text is `text` now → GitBlame
//   POST stagechange {path, head, text} stages one change of a file: `text` is `head` (the last commit's) with it
//   POST stash, pop                   POST checkout {branch | commit}, branch {name, from}, rename {name},
//   POST delete {name, force}, merge {name}, abort, revert {id}
// A chat's tools (server/own/git.ts) reach the same functions through `gitForOwn`, and only the safe ones.
// Git runs hidden, in the folder, with no shell, and every path is checked to stay inside the folder (also through
// links). Nothing here force-pushes, and the only thing that rewrites a commit is commit with `amend`.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { askModel, findModel } from "../ai";
import { readSettings } from "../store";
import { keptAway } from "./ask";
import type {
  BlameCommit,
  GitBlame,
  GitBranch,
  GitBranches,
  GitFile,
  GitGraph,
  GitRef,
  GitReview,
  GitStatus,
  GraphCommit,
  ReviewFinding,
} from "../../src/code/git-types";

type Reply = (status: number, body: unknown) => void;
class Bad extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "",
  ) {
    super(message);
  }
}

const WIN = process.platform === "win32";
const lstat = (p: string) => {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
};
const slashes = (p: string) => p.split(path.sep).join("/");
const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

/** The folder a request is about: an absolute path to one that exists. */
function rootOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || !path.isAbsolute(raw))
    throw new Bad(400, "Say which folder: its full path.");
  const root = path.resolve(raw);
  let dir = false;
  try {
    dir = fs.statSync(root).isDirectory();
  } catch {
    /* not there */
  }
  if (!dir) throw new Bad(400, "That folder doesn't exist (anymore).");
  return root;
}

/** A file in the folder: where it is on disk, and as the page names it (relative, forward slashes). Refused: "..", a
 *  path that ends up outside, anything in .git, and a path that leaves the folder through a link or junction. The
 *  last part may itself be a link or be gone, so it's the folder it lies in that must really be inside. */
function at(root: string, raw: unknown): { full: string; rel: string } {
  const out = () => new Bad(400, "That path is outside the folder.");
  if (typeof raw !== "string" || !raw || raw.includes("\0")) throw new Bad(400, "Say which file.");
  if (raw.split(/[\\/]+/).includes("..")) throw out();
  const full = path.resolve(root, raw.replace(/[\\/]+$/, ""));
  if (!within(root, full)) throw out();
  const rel = slashes(path.relative(root, full));
  if (!rel) throw new Bad(400, "Say which file in the folder.");
  if (rel.split("/").some((s) => s.toLowerCase() === ".git")) throw new Bad(400, "That's git's own folder.");
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    throw new Bad(400, "That folder doesn't exist (anymore).");
  }
  let probe = path.dirname(full);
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

interface Ran {
  ok: boolean;
  out: string;
  err: string;
  missing?: boolean;
  late?: boolean;
}
/** Whether the person has their own way of running ssh (then theirs is used as it is). */
let sshOwn: boolean | null = null;

/** Runs git in the folder, hidden, and gives what it printed and what it complained of. Paths are taken as they are
 *  written (a "*" or "[" in a name is that character), git never stops to ask for anything (a password it needs makes
 *  it fail, and that is said), and reading takes none of git's optional locks. */
function git(
  root: string,
  args: string[],
  o: { input?: string; timeout?: number; read?: boolean; net?: boolean; loose?: boolean } = {},
): Promise<Ran> {
  return new Promise((done) => {
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let size = 0;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_EDITOR: "true",
      GIT_MERGE_AUTOEDIT: "no",
      GCM_INTERACTIVE: "never",
      LC_ALL: "C",
      LANG: "C",
    };
    // (ssh would ask for a passphrase or a new host's key on a terminal nobody sees: it fails instead.)
    if (o.net && !sshOwn && !env.GIT_SSH_COMMAND && !env.GIT_SSH) env.GIT_SSH_COMMAND = "ssh -o BatchMode=yes";
    // (`loose`: without literal paths, which stash needs: with them it leaves new files behind after stashing them.)
    const child = spawn(
      "git",
      [
        ...(o.read ? ["--no-optional-locks"] : []),
        ...(o.loose ? [] : ["--literal-pathspecs"]),
        "-C",
        root,
        "-c",
        "core.quotepath=off",
        ...(o.net ? ["-c", "credential.interactive=never"] : []),
        ...args,
      ],
      { windowsHide: true, timeout: o.timeout ?? 20_000, stdio: ["pipe", "pipe", "pipe"], env },
    );
    child.on("error", (e: any) =>
      done({ ok: false, out: "", err: String(e?.message || e), missing: e?.code === "ENOENT" }),
    );
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size < 24e6) out.push(c);
    });
    child.stderr.on("data", (c: Buffer) => {
      size += c.length;
      if (size < 24e6) err.push(c);
    });
    child.on("close", (code, signal) =>
      done({
        ok: code === 0,
        late: !!signal && code === null,
        out: Buffer.concat(out).toString("utf8"),
        err: Buffer.concat(err).toString("utf8"),
      }),
    );
    child.stdin.on("error", () => {
      /* it ended before reading */
    });
    child.stdin.end(o.input ?? "");
  });
}

/** Files named in what git said ("CONFLICT (content): Merge conflict in a.txt", or a list indented under "would be
 *  overwritten"), for saying which. */
function namedIn(said: string, after: RegExp): string[] {
  const m = after.exec(said);
  if (!m) return [];
  const list: string[] = [];
  for (const line of said
    .slice(m.index + m[0].length)
    .split(/\r?\n/)
    .slice(1)) {
    if (!/^\s+\S/.test(line)) break;
    list.push(line.trim());
  }
  return list;
}
const some = (list: string[]) =>
  list.length > 4 ? `${list.slice(0, 4).join(", ")} and ${list.length - 4} more` : list.join(", ");

/** Why git didn't do it, in plain words where the reason is a known one; else what git (or a hook) said itself. */
function why(r: Ran, doing: string): Bad {
  const said = `${r.err}\n${r.out}`;
  if (r.missing) return new Bad(400, "Git isn't installed on this computer (or isn't on the PATH).");
  if (r.late)
    return new Bad(
      400,
      `${doing} took too long and was stopped. If it was waiting to be signed in, sign in to the remote once in a terminal (for example with git fetch), then try again.`,
    );
  if (
    /terminal prompts disabled|could not read (Username|Password)|Authentication failed|cannot prompt|GCM_INTERACTIVE|Permission denied \(publickey|Host key verification failed|passphrase|denied to |returned error: 40[13]/i.test(
      said,
    )
  )
    return new Bad(
      400,
      `${doing} needs you to be signed in to the remote, and git can't ask for that here. Sign in once outside the app (in a terminal: git fetch, or with your Git Credential Manager), then try again. Git says: ${tail(said)}`,
    );
  if (
    /Could not resolve host|unable to access|Could not read from remote repository|Connection (timed out|refused)|does not appear to be a git repository|repository .* not found/i.test(
      said,
    )
  )
    return new Bad(400, `${doing} couldn't reach the remote. Git says: ${tail(said)}`);
  if (/tell me who you are|empty ident|unable to auto-detect email/i.test(said))
    return new Bad(
      400,
      'Git doesn\'t know who you are yet. In a terminal: git config --global user.name "Your name", then git config --global user.email you@example.com. Then try again.',
    );
  if (/index\.lock/.test(said))
    return new Bad(
      400,
      "Git is busy in this repository (another git is at work, or one was cut off and left .git/index.lock). Try again in a moment.",
    );
  if (/\[rejected\].*\((fetch first|non-fast-forward)\)|Updates were rejected/i.test(said))
    return new Bad(
      409,
      "The remote has commits this branch doesn't have yet, so pushing was refused (nothing is ever forced from here). Pull or Sync first, then push.",
    );
  const over = namedIn(said, /Your local changes to the following files would be overwritten by \w+:/i);
  if (over.length)
    return new Bad(
      409,
      `${doing} would overwrite changes you haven't committed, in ${some(over)}. Commit them or stash them first (the ⋯ menu has Stash), then try again.`,
    );
  const lost = namedIn(said, /The following untracked working tree files would be (overwritten|removed) by \w+:/i);
  if (lost.length)
    return new Bad(
      409,
      `${doing} would overwrite files git doesn't track yet: ${some(lost)}. Move them away, or commit them, then try again.`,
    );
  const conflicts = [
    ...said.matchAll(
      /CONFLICT \([^)]*\): .*?(?:Merge conflict in |deleted in \S+ and modified in \S+\. Version \S+ of )(.+?)(?: left in tree\.)?$/gm,
    ),
  ].map((m) => m[1].trim());
  if (conflicts.length || /Automatic merge failed|fix conflicts/i.test(said))
    return new Bad(
      409,
      `${doing} stopped at conflicts${conflicts.length ? ` in ${some(conflicts)}` : ""}. Settle each file (they're under Merge changes), stage it, then commit. Or abort it from the ⋯ menu.`,
    );
  if (/not a git repository/i.test(said)) return new Bad(400, "This folder isn't a git repository.");
  const text = tail(said);
  return new Bad(
    400,
    text ? `${doing} didn't work. Git says: ${text}` : `${doing} didn't work, and git didn't say why.`,
  );
}
/** What git said, without its notes about line endings and its hints, shortened from the front when long. */
function tail(said: string): string {
  const text = said
    .split("\n")
    .filter((l) => !/^warning: .*\b(LF|CRLF) will be replaced\b/.test(l) && !/^hint:/.test(l))
    .join("\n")
    .trim();
  return text.length > 700 ? `…${text.slice(-700)}` : text;
}

interface Repo {
  prefix: string;
  gitDir: string;
}
/** Where the folder lies in its repository ("" at its top, "sub/dir/" below) and its git folder. Not one: refused. */
async function repoOf(root: string): Promise<Repo> {
  const r = await git(root, ["rev-parse", "--show-prefix", "--absolute-git-dir"], { timeout: 5000, read: true });
  if (r.missing) throw why(r, "That");
  if (!r.ok) throw new Bad(400, "This folder isn't a git repository.");
  const [prefix = "", gitDir = ""] = r.out.split(/\r?\n/);
  return { prefix, gitDir };
}
async function tryRepo(root: string): Promise<Repo | null> {
  try {
    return await repoOf(root);
  } catch (e) {
    if (e instanceof Bad && /isn't a git repository/.test(e.message)) return null;
    throw e;
  }
}

function doingOf(gitDir: string): GitStatus["doing"] {
  const has = (n: string) => fs.existsSync(path.join(gitDir, n));
  return has("rebase-merge") || has("rebase-apply")
    ? "rebase"
    : has("MERGE_HEAD")
      ? "merge"
      : has("CHERRY_PICK_HEAD")
        ? "cherry-pick"
        : has("REVERT_HEAD")
          ? "revert"
          : "";
}

const LETTER: Record<string, GitFile["x"]> = { M: "M", T: "M", A: "A", D: "D", R: "R", C: "A" };

// ---- Reading ----------------------------------------------------------------------------------------------------------

async function status(root: string): Promise<GitStatus> {
  const none: GitStatus = {
    repo: false,
    branch: "",
    head: "",
    detached: false,
    unborn: false,
    upstream: "",
    ahead: 0,
    behind: 0,
    remotes: [],
    staged: [],
    changes: [],
    conflicts: [],
    doing: "",
    stashes: 0,
    sig: "",
  };
  const repo = await tryRepo(root);
  if (!repo) return none;
  const [st, remotes, stash, refs] = await Promise.all([
    git(root, ["status", "--porcelain=v2", "-z", "--branch", "-uall", "--", "."], { read: true, timeout: 30_000 }),
    git(root, ["remote"], { read: true, timeout: 5000 }),
    git(root, ["stash", "list", "--format=%gd"], { read: true, timeout: 5000 }),
    git(root, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes", "refs/tags"], {
      read: true,
      timeout: 8000,
    }),
  ]);
  if (!st.ok) throw why(st, "Reading the repository's state");
  const s: GitStatus = {
    ...none,
    repo: true,
    remotes: remotes.out.split(/\r?\n/).filter(Boolean),
    stashes: stash.out.split(/\r?\n/).filter(Boolean).length,
  };
  const rel = (p: string) => (repo.prefix && p.startsWith(repo.prefix) ? p.slice(repo.prefix.length) : p);
  const parts = st.out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (!e) continue;
    if (e.startsWith("# ")) {
      const [, key, ...val] = e.split(" "),
        v = val.join(" ");
      if (key === "branch.oid") {
        s.unborn = v === "(initial)";
        s.head = s.unborn ? "" : v.slice(0, 7);
      } else if (key === "branch.head") {
        s.detached = v === "(detached)";
        s.branch = s.detached ? "" : v;
      } else if (key === "branch.upstream") s.upstream = v;
      else if (key === "branch.ab") {
        const m = /\+(\d+) -(\d+)/.exec(v);
        if (m) {
          s.ahead = Number(m[1]);
          s.behind = Number(m[2]);
        }
      }
      continue;
    }
    const f = e.split(" ");
    if (e[0] === "?") {
      s.changes.push({ path: rel(e.slice(2)), x: "U" });
      continue;
    }
    if (e[0] === "u") {
      s.conflicts.push({ path: rel(f.slice(10).join(" ")), x: "!" });
      continue;
    }
    if (e[0] !== "1" && e[0] !== "2") continue;
    const xy = f[1],
      p = rel(f.slice(e[0] === "2" ? 9 : 8).join(" ")),
      from = e[0] === "2" ? rel(parts[++i] || "") : undefined;
    if (xy[0] !== ".") s.staged.push({ path: p, x: LETTER[xy[0]] || "M", ...(from && xy[0] === "R" ? { from } : {}) });
    if (xy[1] !== ".") s.changes.push({ path: p, x: LETTER[xy[1]] === "A" ? "M" : LETTER[xy[1]] || "M" });
  }
  if (
    s.upstream &&
    !(await git(root, ["rev-parse", "--verify", "--quiet", `${s.upstream}^{commit}`], { read: true, timeout: 5000 })).ok
  )
    s.gone = true;
  s.doing = doingOf(repo.gitDir);
  if (s.doing === "merge") {
    try {
      s.mergeMsg = fs
        .readFileSync(path.join(repo.gitDir, "MERGE_MSG"), "utf8")
        .split("\n")
        .filter((l) => !l.startsWith("#"))
        .join("\n")
        .trim();
    } catch {
      /* none */
    }
  }
  const byName = (a: GitFile, b: GitFile) => a.path.localeCompare(b.path);
  s.staged.sort(byName);
  s.changes.sort(byName);
  s.conflicts.sort(byName);
  s.sig = crypto.createHash("sha1").update(`${s.head}\n${s.branch}\n${refs.out}`).digest("hex").slice(0, 16);
  return s;
}

/** "[ahead 1, behind 2]" as for-each-ref says it. */
function track(t: string): Pick<GitBranch, "ahead" | "behind" | "gone"> {
  if (/gone/.test(t)) return { gone: true };
  return { ahead: Number(/ahead (\d+)/.exec(t)?.[1] || 0), behind: Number(/behind (\d+)/.exec(t)?.[1] || 0) };
}

async function branches(root: string): Promise<GitBranches> {
  await repoOf(root);
  const [r, t] = await Promise.all([
    git(
      root,
      [
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname)%1f%(HEAD)%1f%(upstream:short)%1f%(upstream:track)%1f%(committerdate:unix)%1f%(objectname:short)%1f%(subject)",
        "refs/heads",
        "refs/remotes",
      ],
      { read: true, timeout: 10_000 },
    ),
    git(root, ["tag", "--list", "--sort=-creatordate"], { read: true, timeout: 10_000 }),
  ]);
  if (!r.ok) throw why(r, "Reading the branches");
  const list: GitBranch[] = [];
  for (const line of r.out.split(/\r?\n/)) {
    if (!line) continue;
    const [ref, head, up, tr, when, short, subject = ""] = line.split("\x1f");
    if (ref.endsWith("/HEAD") && ref.startsWith("refs/remotes/")) continue;
    const remote = ref.startsWith("refs/remotes/");
    list.push({
      name: ref.replace(/^refs\/(heads|remotes)\//, ""),
      remote,
      current: head === "*",
      at: Number(when) * 1000,
      short,
      subject,
      ...(up ? { upstream: up, ...track(tr) } : {}),
    });
  }
  return { branches: list, tags: t.out.split(/\r?\n/).filter(Boolean).slice(0, 500) };
}

/** "HEAD -> main, tag: v1, origin/main" as %D says it: the refs on a commit, sorted as they're shown. */
function refsOf(d: string, remotes: string[]): { refs: GitRef[]; head: boolean } {
  const refs: GitRef[] = [];
  let head = false;
  for (const raw of d
    .split(", ")
    .map((x) => x.trim())
    .filter(Boolean)) {
    if (raw === "HEAD") {
      head = true;
      refs.push({ name: "HEAD", kind: "head" });
    } else if (raw.startsWith("HEAD -> ")) {
      head = true;
      refs.push({ name: raw.slice(8), kind: "head" });
    } else if (raw.startsWith("tag: ")) refs.push({ name: raw.slice(5), kind: "tag" });
    else if (raw.endsWith("/HEAD") && remotes.some((r) => raw === `${r}/HEAD`)) continue;
    else refs.push({ name: raw, kind: remotes.some((r) => raw.startsWith(`${r}/`)) ? "remote" : "branch" });
  }
  const order = { head: 0, branch: 1, remote: 2, tag: 3 };
  return { refs: refs.sort((a, b) => order[a.kind] - order[b.kind]), head };
}

async function graph(root: string, q: URLSearchParams): Promise<GitGraph> {
  await repoOf(root);
  const all = q.get("all") === "1";
  const skip = Math.max(0, Math.floor(Number(q.get("skip")) || 0)),
    limit = Math.min(400, Math.max(1, Math.floor(Number(q.get("limit")) || 120)));
  const [hasHead, up, remotes] = await Promise.all([
    git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { read: true, timeout: 5000 }),
    git(root, ["rev-parse", "--symbolic-full-name", "@{u}"], { read: true, timeout: 5000 }),
    git(root, ["remote"], { read: true, timeout: 5000 }),
  ]);
  const upstream = up.ok ? up.out.trim() : "";
  const from = all
    ? ["--branches", "--remotes", "--tags", ...(hasHead.ok ? ["HEAD"] : [])]
    : hasHead.ok
      ? ["HEAD", ...(upstream ? [upstream] : [])]
      : [];
  if (!from.length) return { commits: [], more: false };
  const r = await git(
    root,
    [
      "log",
      "--topo-order",
      "--decorate=short",
      "--format=%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f%b",
      `--skip=${skip}`,
      `--max-count=${limit + 1}`,
      ...from,
      "--",
    ],
    { read: true, timeout: 30_000 },
  );
  if (!r.ok && !/does not have any commits|unknown revision/.test(r.err)) throw why(r, "Reading the history");
  const names = remotes.out.split(/\r?\n/).filter(Boolean);
  const commits: GraphCommit[] = r.out
    .split("\x1e")
    .slice(1)
    .map((block) => {
      const [id = "", parents = "", author = "", email = "", when = "0", d = "", subject = "", ...body] =
        block.split("\x1f");
      const { refs, head } = refsOf(d, names);
      const b = body.join("\x1f").trim();
      return {
        id,
        parents: parents.split(" ").filter(Boolean),
        author,
        email,
        at: Number(when) * 1000,
        subject,
        body: b.length > 3000 ? `${b.slice(0, 3000)}…` : b,
        refs,
        ...(head ? { head } : {}),
      };
    })
    .filter((c) => c.id);
  const out: GitGraph = { commits: commits.slice(0, limit), more: commits.length > limit };
  if (!skip && upstream && hasHead.ok) {
    const lr = await git(root, ["rev-list", "--left-right", "--max-count=2000", `HEAD...${upstream}`], {
      read: true,
      timeout: 10_000,
    });
    const ids = lr.out.split(/\r?\n/).filter(Boolean);
    out.outgoing = ids.filter((x) => x[0] === "<").map((x) => x.slice(1));
    out.incoming = ids.filter((x) => x[0] === ">").map((x) => x.slice(1));
  }
  return out;
}

/** The files a commit changed (those in the folder), against its first parent: for a merge, what it brought in
 *  (workspace.ts's own answer lists none for a merge). */
async function files(root: string, q: URLSearchParams) {
  const { prefix } = await repoOf(root);
  const id = revOf(q.get("rev"));
  const parents = (await git(root, ["rev-list", "--parents", "-n", "1", id], { timeout: 5000, read: true })).out
    .trim()
    .split(" ")
    .slice(1);
  const r = await git(
    root,
    [
      "diff-tree",
      "--no-commit-id",
      "--name-status",
      "-r",
      "-M",
      "-z",
      ...(parents.length ? [parents[0], id] : ["--root", id]),
    ],
    { timeout: 15_000, read: true },
  );
  if (!r.ok) throw new Bad(404, "That commit isn't in this repository.");
  const parts = r.out.split("\0"),
    changes: { path: string; git: "M" | "A" | "D" }[] = [];
  for (let i = 0; i + 1 < parts.length; i++) {
    const s = parts[i].trim()[0];
    if (!s) continue;
    if (s === "R" || s === "C") {
      const from = parts[++i],
        to = parts[++i];
      if (s === "R") changes.push({ path: from, git: "D" });
      changes.push({ path: to, git: "A" });
    } else changes.push({ path: parts[++i], git: s === "A" ? "A" : s === "D" ? "D" : "M" });
  }
  return {
    id,
    merge: parents.length > 1,
    changes: changes.filter((c) => c.path.startsWith(prefix)).map((c) => ({ ...c, path: c.path.slice(prefix.length) })),
  };
}

const BOM = "﻿";
/** Text with its line ends as "\n" and without a byte-order mark (as the editor holds it). */
const lf = (s: string) => (s.startsWith(BOM) ? s.slice(1) : s).replace(/\r\n?/g, "\n");
const ZERO = /^0{40}$/;

/** Who last changed each line of a file, as `git blame --porcelain` says, for the file's text as the editor has it
 *  now (saved or not: lines not saved yet are "not committed yet"). Its lines are given the line ends and byte-order
 *  mark of the file on disk, so they compare with what git has. */
async function blame(root: string, b: any): Promise<GitBlame> {
  await repoOf(root);
  const { full, rel } = at(root, b?.path);
  if (typeof b?.text !== "string") throw new Bad(400, "Say what the file holds now.");
  if (b.text.length > 6_000_000) throw new Bad(413, "That file is too big to say who changed each line.");
  let disk = "";
  try {
    const buf = fs.readFileSync(full);
    disk = buf.subarray(0, 65536).toString("utf8");
  } catch {
    /* not on disk (yet): as git has it */
  }
  let text = lf(b.text);
  if (/\r\n/.test(disk)) text = text.replace(/\n/g, "\r\n");
  if (disk.startsWith(BOM)) text = BOM + text;
  const r = await git(root, ["blame", "--porcelain", "--contents", "-", "--", rel], {
    input: text,
    read: true,
    timeout: 30_000,
  });
  if (!r.ok) {
    if (
      /no such path|does not have any commits|bad revision|no such ref|unknown revision|not have any commits/i.test(
        r.err,
      )
    )
      return { commits: [], lines: [], none: true };
    throw why(r, "Reading who changed each line");
  }
  const commits: BlameCommit[] = [],
    index = new Map<string, number>(),
    lines: number[] = [];
  let cur = -1,
    final = 0;
  for (const l of r.out.split("\n")) {
    if (l.startsWith("\t")) {
      if (final > 0) lines[final - 1] = cur;
      continue;
    }
    const h = /^([0-9a-f]{40}) \d+ (\d+)/.exec(l);
    if (h) {
      final = Number(h[2]);
      if (ZERO.test(h[1])) {
        cur = -1;
        continue;
      }
      let i = index.get(h[1]);
      if (i === undefined) {
        i = commits.length;
        index.set(h[1], i);
        commits.push({ id: h[1], author: "", email: "", at: 0, subject: "", message: "" });
      }
      cur = i;
      continue;
    }
    if (cur < 0) continue;
    const sp = l.indexOf(" "),
      key = sp > 0 ? l.slice(0, sp) : l,
      val = sp > 0 ? l.slice(sp + 1).replace(/\r$/, "") : "";
    const c = commits[cur];
    if (key === "author") c.author = val;
    else if (key === "author-mail") c.email = val.replace(/^<|>$/g, "");
    else if (key === "author-time") c.at = Number(val) * 1000;
    else if (key === "summary") c.subject = val;
  }
  for (let i = 0; i < lines.length; i++) if (lines[i] === undefined) lines[i] = -1;
  // The whole message of each commit (the hover shows it), and who "you" are.
  const ids = commits.slice(0, 600).map((c) => c.id);
  const [msgs, me] = await Promise.all([
    ids.length
      ? git(root, ["show", "-s", "--format=%x1e%H%x1f%B", ...ids], { read: true, timeout: 20_000 })
      : Promise.resolve({ ok: true, out: "", err: "" } as Ran),
    git(root, ["config", "user.name"], { read: true, timeout: 5000 }),
  ]);
  const body = new Map<string, string>();
  for (const block of msgs.out.split("\x1e").slice(1)) {
    const at = block.indexOf("\x1f");
    body.set(block.slice(0, at), block.slice(at + 1).trim());
  }
  const name = me.out.trim();
  for (const c of commits) {
    const m = body.get(c.id) || c.subject;
    c.message = m.length > 3000 ? `${m.slice(0, 3000)}…` : m;
    if (name && c.author === name) c.mine = true;
  }
  return { commits, lines };
}

// ---- Doing ------------------------------------------------------------------------------------------------------------

/** The files a request names, checked (and for a moved file, where it came from too). */
function pathsOf(root: string, raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.length) throw new Bad(400, "Say which files.");
  if (raw.length > 20_000)
    throw new Bad(400, "That's more files than can be done from here at once. Do it in a terminal.");
  return [...new Set(raw.map((p) => at(root, p).rel))];
}
const nul = (list: string[]) => list.join("\0") + "\0";
const FROM = ["--pathspec-from-file=-", "--pathspec-file-nul"];

async function stage(root: string, b: any) {
  await repoOf(root);
  const paths = b?.all ? ["."] : pathsOf(root, b?.paths);
  // (A deleted file is staged as deleted: `add -A` takes it out of what's staged.)
  const here = b?.all ? paths : paths.filter((p) => lstat(path.join(root, p))),
    gone = b?.all ? [] : paths.filter((p) => !here.includes(p));
  if (here.length) {
    const r = await git(root, ["add", "-A", ...FROM], { input: nul(here), timeout: 60_000 });
    if (!r.ok) throw why(r, "Staging");
  }
  if (gone.length) {
    const r = await git(root, ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch", ...FROM], {
      input: nul(gone),
      timeout: 60_000,
    });
    if (!r.ok) throw why(r, "Staging");
  }
  return { ok: true };
}

async function unstage(root: string, b: any) {
  await repoOf(root);
  const paths = b?.all ? ["."] : pathsOf(root, b?.paths);
  const born = (await git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { timeout: 5000 })).ok;
  const r = born
    ? await git(root, ["reset", "--quiet", "HEAD", ...FROM], { input: nul(paths), timeout: 60_000 })
    : await git(root, ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch", ...FROM], {
        input: nul(paths),
        timeout: 60_000,
      });
  // (reset says "Unstaged changes after reset" and answers 1 on some versions: that's not a failure.)
  if (!r.ok && r.err.trim()) throw why(r, "Unstaging");
  return { ok: true };
}

/** Stages one change of a file (VS Code's "Stage change" in the editor's gutter): `text` is the file as the last
 *  commit has it (`head`, as the page had it) with that one change made. When nothing of the file is staged yet, that
 *  is what's staged; when something is, the change goes in beside it (a three-way merge of the staged version, the
 *  last commit, and `text`), and an overlap is refused. The file's line ends and byte-order mark are git's. */
async function stageChange(root: string, b: any) {
  await repoOf(root);
  const { rel } = at(root, b?.path);
  if (typeof b?.head !== "string" || typeof b?.text !== "string") throw new Bad(400, "Say which change to stage.");
  const head = await git(root, ["show", `HEAD:./${rel}`], { read: true, timeout: 10_000 });
  if (!head.ok)
    throw new Bad(
      400,
      "The last commit doesn't have this file, so there is no change of it to stage on its own. Stage the whole file.",
    );
  if (head.out.includes("\0") || head.out.includes("�"))
    throw new Bad(
      400,
      "This file isn't plain UTF-8 text, so one change of it can't be staged from here. Stage the whole file.",
    );
  if (lf(head.out) !== lf(b.head))
    throw new Bad(409, "The last commit changed meanwhile. Look at the change again, then stage it.");
  const entry = (await git(root, ["ls-files", "--stage", "--", rel], { read: true, timeout: 5000 })).out
    .split("\n")
    .filter(Boolean);
  if (entry.length !== 1 || !/^\d{6} [0-9a-f]+ 0\t/.test(entry[0]))
    throw new Bad(
      400,
      entry.length
        ? "This file is in the middle of a merge. Settle it first."
        : "What's staged has this file as deleted. Unstage that first.",
    );
  const mode = entry[0].slice(0, 6);
  const eol = /\r\n/.test(head.out) ? "\r\n" : "\n",
    bom = head.out.startsWith(BOM) ? BOM : "";
  let next = bom + lf(b.text).replace(/\n/g, eol);
  const staged = await git(root, ["show", `:./${rel}`], { read: true, timeout: 10_000 });
  if (staged.ok && staged.out !== head.out) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "am-stage-"));
    try {
      const f = (n: string, t: string) => {
        const p = path.join(dir, n);
        fs.writeFileSync(p, t);
        return p;
      };
      const r = await git(
        root,
        ["merge-file", "-p", "--quiet", f("staged", staged.out), f("head", head.out), f("change", next)],
        { read: true, timeout: 10_000 },
      );
      if (!r.ok)
        throw new Bad(
          409,
          "Some of this file is staged already, and it overlaps this change, so the change can't be staged on its own. Stage the whole file, or unstage it first.",
        );
      next = r.out;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const top = (await git(root, ["rev-parse", "--show-toplevel"], { read: true, timeout: 5000 })).out.trim();
  const { prefix } = await repoOf(root);
  const h = await git(root, ["hash-object", "-w", "--stdin", "--no-filters"], { input: next, timeout: 10_000 });
  if (!h.ok || !top) throw why(h, "Staging the change");
  const u = await git(top, ["update-index", "--cacheinfo", `${mode},${h.out.trim()},${prefix}${rel}`], {
    timeout: 10_000,
  });
  if (!u.ok) throw why(u, "Staging the change");
  return { ok: true, said: `Staged that change of "${path.basename(rel)}".` };
}

/** Moves files to the Recycle Bin (Windows), without a window or a question; false when that didn't work. */
function recycle(full: string[]): Promise<boolean> {
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -Namespace Am -Name Bin -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; public bool aborted; public IntPtr names; public string title; }
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SHFileOperation(ref Op op);
'@
$op = New-Object 'Am.Bin+Op'
$op.func = 3; $op.from = (($env:AM_RECYCLE -split "\`n") -join [char]0) + [char]0; $op.flags = 0x454
$r = [Am.Bin]::SHFileOperation([ref]$op)
if ($r -ne 0 -or $op.aborted) { exit 1 }`;
  return new Promise((done) => {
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
      { windowsHide: true, timeout: 60_000, stdio: "ignore", env: { ...process.env, AM_RECYCLE: full.join("\n") } },
    );
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0 && full.every((f) => !lstat(f))));
  });
}

/** Throws away what changed in files since they were staged (or since the last commit, when they weren't): as VS Code's
 *  Discard. A file git doesn't track is deleted (to the Recycle Bin on Windows), which the page must have said it
 *  knows (`untracked` names it): a file that became untracked only since the page looked is left alone. */
async function discard(root: string, b: any) {
  await repoOf(root);
  const known = new Set<string>(
    Array.isArray(b?.untracked)
      ? b.untracked.filter((p: unknown) => typeof p === "string").map((p: string) => p.replace(/[\\/]+$/, ""))
      : [],
  );
  const s = await status(root);
  const wanted = b?.all ? null : new Set(pathsOf(root, b?.paths));
  if (wanted && s.conflicts.some((c) => wanted.has(c.path)))
    throw new Bad(400, "That file is in the middle of a merge. Settle it (or stage it as it is), or abort the merge.");
  const pick = s.changes.filter((c) => !wanted || wanted.has(c.path));
  if (!pick.length) throw new Bad(400, "Nothing of that differs anymore.");
  const tracked = pick.filter((c) => c.x !== "U").map((c) => c.path),
    fresh = pick.filter((c) => c.x === "U").map((c) => c.path);
  if (fresh.some((p) => !known.has(p)))
    throw new Bad(
      409,
      "A file changed meanwhile: git doesn't track it now, so throwing its changes away would delete it. Look again.",
    );
  if (tracked.length) {
    const r = await git(root, ["checkout", "--quiet", ...FROM], { input: nul(tracked), timeout: 60_000 });
    if (!r.ok) throw why(r, "Throwing the changes away");
  }
  let deleted = 0,
    recycled = false;
  if (fresh.length) {
    const full = fresh
      .map((p) => at(root, p).full)
      .filter((f) => {
        const st = lstat(f);
        return st && (!st.isDirectory() || st.isSymbolicLink());
      });
    const links = full.filter((f) => lstat(f)?.isSymbolicLink()),
      files = full.filter((f) => !links.includes(f));
    for (const f of links) {
      try {
        fs.unlinkSync(f);
      } catch {
        try {
          fs.rmdirSync(f);
        } catch {
          /* left */
        }
      }
    }
    recycled = WIN && files.length > 0 && (await recycle(files));
    for (const f of files) {
      if (!lstat(f)) continue;
      try {
        fs.rmSync(f, { force: true, maxRetries: 2 });
      } catch (e: any) {
        throw new Bad(
          400,
          e?.code === "EBUSY" || e?.code === "EPERM" || e?.code === "EACCES"
            ? `"${path.basename(f)}" can't be deleted: another program has it open, or it isn't allowed.`
            : String(e?.message || e),
        );
      }
    }
    deleted = full.length;
  }
  return { ok: true, restored: tracked.length, deleted, recycled };
}

async function commit(root: string, b: any) {
  await repoOf(root);
  const amend = !!b?.amend;
  let message = typeof b?.message === "string" ? b.message.replace(/\r\n?/g, "\n").trim() : "";
  if (message.length > 20_000) throw new Bad(400, "That message is too long for a commit.");
  const s = await status(root);
  if (s.conflicts.length)
    throw new Bad(
      400,
      `Settle the conflicts first: ${some(s.conflicts.map((c) => c.path))}. Stage each file once it's settled, then commit.`,
    );
  if (s.doing === "rebase")
    throw new Bad(400, "A rebase is under way in this repository. Go on with it (or give it up) in a terminal.");
  if (!message && s.doing === "merge") message = s.mergeMsg || "";
  if (!message && !amend) throw new Bad(400, "Write the commit's message first.");
  if (amend && s.unborn) throw new Bad(400, "There's no commit yet to amend.");
  let all = false;
  if (!s.staged.length) {
    if (s.changes.length) {
      // Nothing staged: every change in the folder goes in (VS Code's smart commit).
      const r = await git(root, ["add", "-A", "--", "."], { timeout: 60_000 });
      if (!r.ok) throw why(r, "Staging the changes");
      all = true;
    } else if (!amend && s.doing !== "merge")
      throw new Bad(400, "Nothing changed since the last commit, so there's nothing to commit.");
  }
  const args = [
    "commit",
    "--quiet",
    ...(amend ? ["--amend"] : []),
    ...(message ? ["--file=-", "--cleanup=strip"] : ["--no-edit"]),
  ];
  // (Hooks run as they do in a terminal, so this may take a while.)
  const done = await git(root, args, { input: message, timeout: 180_000 });
  if (!done.ok) {
    if (all) await git(root, ["reset", "--quiet"], { timeout: 30_000 }); // (back as it was: nothing staged)
    throw why(done, amend ? "Amending" : "The commit");
  }
  const last = (await git(root, ["log", "-1", "--format=%h%x1f%s", "--shortstat"], { timeout: 5000, read: true })).out
    .trim()
    .split(/\r?\n/);
  const [short = "", subject = ""] = (last[0] || "").split("\x1f"),
    files = Number(/(\d+) files? changed/.exec(last.join("\n"))?.[1] || 0);
  return {
    ok: true,
    short,
    subject,
    files,
    said: `${amend ? "Amended" : "Committed"} ${files ? `${files === 1 ? "1 file" : `${files} files`}: ` : ""}"${subject}" (${short})`,
  };
}

// ---- Remotes ----------------------------------------------------------------------------------------------------------

const NET = 120_000;
async function sshIsOwn(root: string) {
  if (sshOwn === null)
    sshOwn = !!(await git(root, ["config", "--get", "core.sshCommand"], { timeout: 5000, read: true })).out.trim();
}
/** The remote a branch without an upstream is published to: "origin" when there is one, else the only one. */
function remoteFor(s: GitStatus): string {
  if (!s.remotes.length)
    throw new Bad(
      400,
      "This repository has no remote to push to. Add one in a terminal (git remote add origin <address>), then publish the branch.",
    );
  return s.remotes.includes("origin") ? "origin" : s.remotes[0];
}
function onBranch(s: GitStatus, doing: string) {
  if (s.detached)
    throw new Bad(
      400,
      `HEAD isn't on a branch (it's at the commit ${s.head}), so there's nothing to ${doing}. Switch to a branch, or make one here, first.`,
    );
  if (s.unborn) throw new Bad(400, `There's no commit yet, so there's nothing to ${doing}. Commit first.`);
}

/** Where Push sends the branch: its upstream (the remote and the branch there, as git's config has them), or, without
 *  one, the branch of the same name on the remote it would be published to. */
async function pushPlan(root: string, s?: GitStatus) {
  s ||= await status(root);
  onBranch(s, "push");
  if (!s.upstream || s.gone) {
    const remote = remoteFor(s);
    return {
      publish: true,
      remote,
      ref: `refs/heads/${s.branch}`,
      target: `${remote}/${s.branch}`,
      branch: s.branch,
      ahead: s.ahead,
    };
  }
  const [remote, ref] = await Promise.all(
    ["remote", "merge"].map(async (k) =>
      (await git(root, ["config", "--get", `branch.${s!.branch}.${k}`], { timeout: 5000, read: true })).out.trim(),
    ),
  );
  if (!remote || remote === "." || !ref.startsWith("refs/heads/"))
    throw new Bad(
      400,
      `${s.branch} follows ${s.upstream}, which isn't a branch on a remote, so it isn't pushed from here.`,
    );
  return { publish: false, remote, ref, target: s.upstream, branch: s.branch, ahead: s.ahead };
}

/** `exact`: to the upstream named in full (remote and branch), whatever git's push settings would pick (Archmarshal's
 *  own tools: only ever where the person was asked about). */
async function push(root: string, s?: GitStatus, exact = false) {
  await sshIsOwn(root);
  s ||= await status(root);
  onBranch(s, "push");
  if (!s.upstream || s.gone) {
    const remote = remoteFor(s);
    const r = await git(root, ["push", "--set-upstream", remote, `refs/heads/${s.branch}:refs/heads/${s.branch}`], {
      timeout: NET,
      net: true,
    });
    if (!r.ok) throw why(r, "Publishing the branch");
    return { ok: true, said: `Published ${s.branch} to ${remote}.` };
  }
  if (!s.ahead) return { ok: true, said: `Nothing to push: ${s.upstream} already has every commit of ${s.branch}.` };
  const plan = exact ? await pushPlan(root, s) : null;
  const r = await git(root, plan ? ["push", plan.remote, `refs/heads/${s.branch}:${plan.ref}`] : ["push"], {
    timeout: NET,
    net: true,
  });
  if (!r.ok) throw why(r, "Pushing");
  return { ok: true, said: `Pushed ${s.ahead === 1 ? "1 commit" : `${s.ahead} commits`} to ${s.upstream}.` };
}

async function pull(root: string, s?: GitStatus) {
  await sshIsOwn(root);
  s ||= await status(root);
  onBranch(s, "pull");
  if (!s.upstream)
    throw new Bad(400, `${s.branch} has no upstream branch to pull from. Publish it first (or set one in a terminal).`);
  if (s.gone) throw new Bad(400, `${s.upstream}, the branch ${s.branch} pulls from, isn't on the remote anymore.`);
  // As the person has set git to pull (rebase or merge); unset, a merge, as VS Code does.
  const how = (await git(root, ["config", "--get", "pull.rebase"], { timeout: 5000, read: true })).out.trim();
  const r = await git(root, ["pull", ...(how ? [] : ["--no-rebase"])], { timeout: NET, net: true });
  if (!r.ok) throw why(r, "Pulling");
  return {
    ok: true,
    said: /Already up to date/i.test(r.out)
      ? `${s.branch} was already up to date.`
      : `Pulled ${s.upstream} into ${s.branch}.`,
  };
}

async function fetchAll(root: string) {
  await repoOf(root);
  await sshIsOwn(root);
  const s = await status(root);
  if (!s.remotes.length) throw new Bad(400, "This repository has no remote to fetch from.");
  const r = await git(root, ["fetch", "--all", "--prune"], { timeout: NET, net: true });
  if (!r.ok) throw why(r, "Fetching");
  const after = await status(root);
  return {
    ok: true,
    said: after.behind
      ? `Fetched: ${after.behind === 1 ? "1 commit" : `${after.behind} commits`} to pull into ${after.branch}.`
      : "Fetched. Nothing new for this branch.",
  };
}

async function sync(root: string) {
  await repoOf(root);
  let s = await status(root);
  onBranch(s, "sync");
  if (!s.upstream || s.gone) return push(root, s);
  // (Pulled always, as VS Code does: the remote may have new commits since the last fetch.)
  const said: string[] = [];
  const pulled = await pull(root, s);
  s = await status(root);
  if (!/already up to date/.test(pulled.said)) said.push(pulled.said);
  if (s.ahead) said.push((await push(root, s)).said);
  return { ok: true, said: said.join(" ") || `${s.branch} and ${s.upstream} were already the same.` };
}

// ---- Branches, stash, merge -------------------------------------------------------------------------------------------

/** A name git takes for a new branch (refused: what git wouldn't take, and anything that reads as an option). */
async function branchName(root: string, raw: unknown): Promise<string> {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) throw new Bad(400, "Give the branch a name.");
  if (
    name.startsWith("-") ||
    !(await git(root, ["check-ref-format", "--branch", name], { timeout: 5000, read: true })).ok
  )
    throw new Bad(
      400,
      `"${name}" can't be a branch's name (no spaces, no "..", "~", "^", ":", "?", "*", "[" or "\\", and it can't start with "-" or end with "/" or ".lock").`,
    );
  return name;
}
/** A branch that exists, local (refs/heads) or remote (refs/remotes), as the page names it. */
async function existing(
  root: string,
  raw: unknown,
  kind: "heads" | "remotes" | "any",
): Promise<{ name: string; remote: boolean }> {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.startsWith("-") || name.includes("\0")) throw new Bad(400, "Say which branch.");
  for (const k of kind === "any" ? ["heads", "remotes"] : [kind])
    if ((await git(root, ["rev-parse", "--verify", "--quiet", `refs/${k}/${name}`], { timeout: 5000, read: true })).ok)
      return { name, remote: k === "remotes" };
  throw new Bad(404, `There's no branch called ${name} (anymore).`);
}
const revOf = (raw: unknown) => {
  if (typeof raw !== "string" || !/^[0-9a-f]{7,40}$/i.test(raw)) throw new Bad(400, "Say which commit.");
  return raw.toLowerCase();
};

async function checkout(root: string, b: any) {
  await repoOf(root);
  if (b?.commit) {
    const id = revOf(b.commit);
    const r = await git(root, ["switch", "--detach", id], { timeout: 60_000 });
    if (!r.ok) throw why(r, "Checking out the commit");
    return {
      ok: true,
      said: `HEAD is now at ${id.slice(0, 7)}, on no branch. Make a branch here to keep commits made from it.`,
    };
  }
  const br = await existing(root, b?.branch, "any");
  if (!br.remote) {
    const r = await git(root, ["switch", br.name], { timeout: 60_000 });
    if (!r.ok) throw why(r, `Switching to ${br.name}`);
    return { ok: true, said: `On ${br.name} now.` };
  }
  // A remote branch: its local branch of the same name (made to follow it when there's none yet).
  const local = br.name.slice(br.name.indexOf("/") + 1);
  const has = (
    await git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${local}`], { timeout: 5000, read: true })
  ).ok;
  const r = await git(root, has ? ["switch", local] : ["switch", "--create", local, "--track", br.name], {
    timeout: 60_000,
  });
  if (!r.ok) throw why(r, `Switching to ${local}`);
  return {
    ok: true,
    said: has
      ? `On ${local} now (it already existed here; ${br.name} wasn't merged into it).`
      : `On ${local} now, following ${br.name}.`,
  };
}

async function newBranch(root: string, b: any) {
  await repoOf(root);
  const name = await branchName(root, b?.name);
  const from = b?.from
    ? typeof b.from === "string" && /^[0-9a-f]{7,40}$/i.test(b.from)
      ? b.from
      : (await existing(root, b.from, "any")).name
    : "";
  const r = await git(root, ["switch", "--create", name, ...(from ? ["--no-track", from] : [])], { timeout: 60_000 });
  if (!r.ok) throw why(r, `Making the branch ${name}`);
  return {
    ok: true,
    said: `Made ${name}${from ? ` from ${/^[0-9a-f]+$/i.test(from) ? from.slice(0, 7) : from}` : ""}, and switched to it.`,
  };
}

async function rename(root: string, b: any) {
  await repoOf(root);
  const s = await status(root);
  if (s.detached) throw new Bad(400, "HEAD isn't on a branch, so there's no branch to rename.");
  const name = await branchName(root, b?.name);
  const r = await git(root, ["branch", "--move", s.branch, name], { timeout: 10_000 });
  if (!r.ok) throw why(r, "Renaming the branch");
  return { ok: true, said: `Renamed ${s.branch} to ${name}.${s.upstream ? ` It still pushes to ${s.upstream}.` : ""}` };
}

async function remove(root: string, b: any) {
  await repoOf(root);
  const br = await existing(root, b?.name, "heads");
  const s = await status(root);
  if (br.name === s.branch) throw new Bad(400, "That's the branch you're on. Switch to another one first.");
  const r = await git(root, ["branch", b?.force === true ? "-D" : "-d", br.name], { timeout: 10_000 });
  if (!r.ok) {
    if (/not fully merged/i.test(r.err))
      throw new Bad(
        409,
        `${br.name} has commits that no other branch has: deleting it would lose them (unless they're on the remote).`,
        "unmerged",
      );
    throw why(r, `Deleting ${br.name}`);
  }
  return { ok: true, said: `Deleted the branch ${br.name}.` };
}

async function merge(root: string, b: any) {
  await repoOf(root);
  const br = await existing(root, b?.name, "any");
  const s = await status(root);
  if (s.doing) throw new Bad(400, `A ${s.doing} is under way already. Finish it (or abort it) first.`);
  if (s.unborn) throw new Bad(400, "There's no commit on this branch yet to merge into.");
  const r = await git(root, ["merge", "--no-edit", br.name], { timeout: 120_000 });
  if (!r.ok) throw why(r, `Merging ${br.name}`);
  return {
    ok: true,
    said: /Already up to date/i.test(r.out)
      ? `${s.branch || "HEAD"} already has everything of ${br.name}.`
      : /Fast-forward/i.test(r.out)
        ? `Merged ${br.name} into ${s.branch || "HEAD"} (moved forward to it).`
        : `Merged ${br.name} into ${s.branch || "HEAD"}.`,
  };
}

async function abort(root: string) {
  const repo = await repoOf(root);
  const doing = doingOf(repo.gitDir);
  if (!doing) throw new Bad(400, "Nothing is under way to abort.");
  const r = await git(root, [doing, "--abort"], { timeout: 60_000 });
  if (!r.ok) throw why(r, `Aborting the ${doing}`);
  return { ok: true, said: `Gave up the ${doing}: everything is as it was before it.` };
}

async function revert(root: string, b: any) {
  await repoOf(root);
  const id = revOf(b?.id);
  const s = await status(root);
  if (s.doing) throw new Bad(400, `A ${s.doing} is under way already. Finish it (or abort it) first.`);
  const parents =
    (await git(root, ["rev-list", "--parents", "-n", "1", id], { timeout: 5000, read: true })).out.trim().split(" ")
      .length - 1;
  const r = await git(root, ["revert", "--no-edit", ...(parents > 1 ? ["-m", "1"] : []), id], { timeout: 120_000 });
  if (!r.ok) throw why(r, "Reverting the commit");
  return { ok: true, said: `Made a commit that takes back ${id.slice(0, 7)}.` };
}

async function stash(root: string, b: any) {
  await repoOf(root);
  const s = await status(root);
  if (s.unborn) throw new Bad(400, "There's no commit yet, so nothing can be stashed. Commit first.");
  if (!s.staged.length && !s.changes.length) throw new Bad(400, "Nothing changed, so there's nothing to stash.");
  const msg = typeof b?.message === "string" ? b.message.trim().slice(0, 300) : "";
  const r = await git(root, ["stash", "push", "--include-untracked", ...(msg ? ["--message", msg] : [])], {
    timeout: 60_000,
    loose: true,
  });
  if (!r.ok) throw why(r, "Stashing");
  return {
    ok: true,
    said: "Stashed every change: the folder is as the last commit has it. Pop the stash to have them back.",
  };
}

async function pop(root: string) {
  await repoOf(root);
  const s = await status(root);
  if (!s.stashes) throw new Bad(400, "There's no stash to pop.");
  const r = await git(root, ["stash", "pop"], { timeout: 60_000, loose: true });
  if (!r.ok) throw why(r, "Popping the stash");
  return { ok: true, said: "Popped the latest stash: its changes are back." };
}

// ---- A message for the commit, written by a model ---------------------------------------------------------------------

/** What's taken of the changes for the model, at most (characters): all of the diff, and of each new file. */
const MAX_DIFF = 28_000,
  MAX_NEW = 2500;

/** How a commit message is written, after this repository's own commits (the examples are its real ones, without
 *  their trailers). Small models follow the examples more than the rules, so the form is shown as much as said. */
const MESSAGE_STYLE = `You write git commit messages. Answer with the message and nothing else: no code fence, no quotes, no words before or after it.

The first line is the subject: one plain sentence, sentence case, no prefix ("feat:", "fix:" and the like), no trailing period, and not the imperative. It says what changed or what the person now gets, often naming the area first ("The editor gets Go to a file, breadcrumbs, …"). Its length follows the change — many subjects run well past 70 characters — and a colon may split the summary from the detail ("Models on your other computers can be used: add a machine …").

The body comes only when the change needs explaining: a blank line after the subject, then plain prose or "- " bullets in the same voice, sometimes an "Also:" or "Also fixed:" paragraph. No markdown headings, no praise, no "this commit …" preamble, no sign-off. Plain, user-facing words, no jargon. Describe only what the changes show. A release commit has the subject alone. Write in the same language and form as the repository's recent messages.

Messages of this repository, as examples:

Menus stay inside the window and never scroll the page sideways

Voice input is a download: nothing of it comes with the app, which is half the size

Whisper and Parakeet are both downloads in Settings → Voice input, and the first one brings the engine they run on (onnxruntime and transformers.js, about 33 MB), a file of its own in each release; removing the last model removes the engine too. Whisper loads only the files downloaded there and no longer fetches itself on the first press of the microphone, which now says where to set voice input up. The Windows download goes from 79 MB to 35 MB.

Also fixed: stopping before the speech model had loaded could give no text at all.

Models on your other computers can be used: add a machine on your network that runs Ollama, llama.cpp or LM Studio, and its models are in every model menu as your own, not as online ones

Release notes people can read: one line per change, a written summary where the commits say too much

The first release listed every commit since the start with its whole message. Now each change is its subject alone, the loop's rounds and to-do notes are left out, and docs/release-notes/<version>.md replaces a version's commits (written for 0.1.0). Changing such a file rewrites that release's page by itself.`;

/** What the model's answer left of the message: without a code fence or quotes around it and without the label it
 *  sometimes adds ("Message:"), without a leading line of preamble ("Here is the commit message:") and without
 *  chatter after the message ("Let me know if you want it shorter"). Defensive, but it never eats a subject with
 *  its body: only whole lines that can't be part of a message are dropped. */
function cleanMessage(raw: string): string {
  let text = raw.trim();
  // (Words after the message — the answer's tail, not part of it. Only lines that are plainly chatter go, from the
  //  end until the last line of the message; a body line, however it starts, is left alone. It goes before the
  //  preamble is stripped, so "Sure! …\n<message>\nLet me know …" still shows its first line is the preamble.)
  const lines = text.split(/\r?\n/);
  while (
    lines.length > 1 &&
    (/^\s*$/.test(lines[lines.length - 1]) ||
      /^(let me know|i hope\b|hope this\b|hope you\b|hope it\b|feel free\b|explanation:|that'?s the commit|that is the commit|the message above|should you want)/i.test(
        lines[lines.length - 1],
      ))
  )
    lines.pop();
  text = lines.join("\n").trim();
  // (A code fence around it, closed or not: the first fence line and the last one go, what's between stays.)
  if (/^```/.test(text)) {
    text = text
      .replace(/^```[^\n]*\r?\n?/, "")
      .replace(/\r?\n?```\s*$/, "")
      .trim();
  }
  // (A line before the message: "Here is the commit message:", "Sure, here you go:", "Below is the message".)
  text = text
    .replace(
      /^(here'?s\b|here is\b|sure[!.,]?\b|certainly[!.,]?\b|of course[!.,]?\b|below is\b|the commit message is\b|the following is\b|the message is\b)[^\n]*\r?\n+/i,
      "",
    )
    .trim();
  // (The label the model puts in front: "Commit message:", "message:", "Subject:".)
  text = text.replace(/^(commit message|message|subject)\s*:\s*/i, "").trim();
  // (The whole message in quotes.)
  text = text.replace(/^"([\s\S]*)"$/, "$1").trim();
  return text;
}

/** A message for what Commit would commit now (what's staged; with nothing staged, every change), written by the
 *  model the page names from the changes themselves and in the way of the repository's last messages. Files the
 *  project keeps from the model are left out of what it's shown. */
async function message(root: string, b: any): Promise<{ message: string }> {
  const found = findModel(String(b?.model || ""));
  if (!found) throw new Bad(400, "Pick a model first (the one the chat uses writes the message).");
  await repoOf(root);
  const st = await status(root),
    staged = st.staged.length > 0;
  const all = staged ? st.staged : st.changes,
    shown = all.filter((f) => !keptAway(root, f.path)).slice(0, 300);
  if (!all.length) throw new Bad(400, "There are no changes to write a message for.");
  if (!shown.length)
    throw new Bad(
      400,
      "Every changed file is kept from the model (the project's settings), so it has nothing to go by.",
    );
  const tracked = shown.filter((f) => staged || f.x !== "U"),
    fresh = staged ? [] : shown.filter((f) => f.x === "U");
  const diffArgs = [
    "diff",
    ...(staged ? ["--cached"] : st.unborn ? [] : ["HEAD"]),
    "--no-color",
    "--no-ext-diff",
    "-U2",
  ];
  const paths = tracked.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]));
  const stat = tracked.length
    ? (await git(root, [...diffArgs, "--stat=100", "--", ...paths], { read: true, loose: true })).out.trim()
    : "";
  let diff = tracked.length ? (await git(root, [...diffArgs, "--", ...paths], { read: true, loose: true })).out : "";
  if (diff.length > MAX_DIFF)
    diff = `${diff.slice(0, MAX_DIFF)}\n… (the rest of the diff is left out: ${(diff.length - MAX_DIFF).toLocaleString("en")} more characters)`;
  // (A file git doesn't know yet has no diff: its start is shown instead.)
  const added = fresh.slice(0, 12).map((f) => {
    let text = "";
    try {
      const full = path.join(root, f.path),
        size = fs.statSync(full).size;
      if (size < 400_000) {
        const raw = fs.readFileSync(full);
        if (!raw.subarray(0, 4000).includes(0)) text = raw.toString("utf8").slice(0, MAX_NEW);
      }
    } catch {
      /* a folder, or gone */
    }
    return `New file ${f.path}${text ? `:\n${text}${text.length >= MAX_NEW ? "\n…" : ""}` : ""}`;
  });
  const before = (await git(root, ["log", "-8", "--format=%s"], { read: true, loose: true })).out.trim();
  const left = all.length - shown.length;
  const answer = await askModel({
    ...found,
    signal: AbortSignal.timeout(150_000),
    tools: [],
    onText: () => {},
    onThinking: () => {},
    messages: [
      { role: "system", content: MESSAGE_STYLE },
      {
        role: "user",
        content: `${before ? `The repository's most recent commit messages:\n${before}\n\n` : ""}${stat ? `What changed:\n${stat}\n\n` : ""}${fresh.length ? `New files: ${fresh.map((f) => f.path).join(", ")}\n\n` : ""}${left > 0 ? `(${left} more changed file${left === 1 ? " is" : "s are"} not shown to you.)\n\n` : ""}${diff ? `The changes:\n${diff}\n\n` : ""}${added.join("\n\n")}\n\nWrite the commit message.`,
      },
    ],
  });
  const text = cleanMessage(answer.text);
  if (!text) throw new Bad(502, "The model wrote nothing. Try again, or pick another model.");
  return { message: text.slice(0, 4000) };
}

// ---- A review of the changes, by a model ------------------------------------------------------------------------------

/** What's shown to the model at most (characters of the numbered diff); files past it are left out whole. */
const MAX_REVIEW = 60_000,
  MAX_REVIEW_NEW = 12_000;
/** The reviews under way, by the page's id: stopping one ends the model's answer. */
const reviews = new Map<string, AbortController>();

const REVIEW_SYSTEM = `You review code changes before they are committed, as a careful senior engineer would. Look for real problems: bugs, wrong logic, crashes, unhandled errors, security holes, data loss, race conditions, broken edge cases, leftover debugging code, and clear mistakes in names or text. Don't comment on style or formatting, don't praise, and don't describe what the change does.

Each line of the changes starts with its line number in the new version of the file (blank for a removed line), then "+" for an added line, "-" for a removed one, or a space for an unchanged one.

Answer with JSON only: no code fence, no words before or after it. Exactly this form:
{"findings":[{"file":"src/app.ts","line":12,"severity":"high","issue":"What is wrong and why, in one or two sentences."}]}
"file" is the file's path exactly as given after "File:". "line" is the line number in the new version where the problem is. "severity" is "high" (it will break something or lose data), "medium" (it is wrong in some cases) or "low" (worth a second look). Report each problem once, most serious first, at most 20. With nothing worth reporting, answer {"findings":[]}.`;

/** A unified diff with every line numbered as it is in the new version (removed lines unnumbered), per file. */
function numbered(diff: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  let cur: { file: string; lines: string[] } | null = null,
    n = 0;
  const done = () => {
    if (cur) out.push({ file: cur.file, text: cur.lines.join("\n") });
  };
  for (const raw of diff.split("\n")) {
    const l = raw.replace(/\r$/, "");
    if (l.startsWith("diff --git ")) {
      done();
      cur = { file: "", lines: [] };
      continue;
    }
    if (!cur) continue;
    if (l.startsWith("+++ ")) {
      const p = l.slice(4).replace(/\t$/, "");
      if (p !== "/dev/null") cur.file = p.replace(/^b\//, "");
      cur.lines.unshift(`File: ${cur.file}`);
      continue;
    }
    if (l.startsWith("--- ")) {
      const p = l.slice(4).replace(/\t$/, "");
      if (p === "/dev/null") cur.lines.push("(a new file)");
      else cur.file ||= p.replace(/^a\//, "");
      continue;
    }
    if (/^(index |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to)/.test(l)) {
      if (l.startsWith("deleted file")) cur.lines.push("(the file is deleted)");
      continue;
    }
    if (l.startsWith("Binary files")) {
      cur.lines.push("(a binary file: not shown)");
      continue;
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(l);
    if (h) {
      n = Number(h[1]);
      cur.lines.push(`@@${h[2] ? ` ${h[2].trim()}` : ""}`);
      continue;
    }
    if (l.startsWith("+")) cur.lines.push(`${String(n++).padStart(5)} +${l.slice(1)}`);
    else if (l.startsWith("-")) cur.lines.push(`      -${l.slice(1)}`);
    else if (l.startsWith(" ")) cur.lines.push(`${String(n++).padStart(5)}  ${l.slice(1)}`);
    else if (l.startsWith("\\")) continue;
  }
  done();
  // (A file whose head named no "+++" line, deleted or binary, takes its name from the "diff --git" line's.)
  return out.filter((f) => f.file);
}

const SEVERITY: Record<string, ReviewFinding["severity"]> = {
  high: "high",
  critical: "high",
  blocker: "high",
  error: "high",
  major: "high",
  bug: "high",
  medium: "medium",
  moderate: "medium",
  warning: "medium",
  low: "low",
  minor: "low",
  info: "low",
  nit: "low",
  suggestion: "low",
  note: "low",
};
/** The findings in a model's answer, when it gave the JSON asked for (in a fence, or with words around it, it's still
 *  found); null when there's none to read. */
function findingsOf(answer: string): ReviewFinding[] | null {
  const t = answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const tries = [t, t.replace(/^```[\w-]*\s*\n?/, "").replace(/\n?```\s*$/, "")];
  const a = t.indexOf("{"),
    z = t.lastIndexOf("}");
  if (a >= 0 && z > a) tries.push(t.slice(a, z + 1));
  const a2 = t.indexOf("["),
    z2 = t.lastIndexOf("]");
  if (a2 >= 0 && z2 > a2) tries.push(t.slice(a2, z2 + 1));
  for (const s of tries) {
    let v: any;
    try {
      v = JSON.parse(s);
    } catch {
      continue;
    }
    const list = Array.isArray(v)
      ? v
      : Array.isArray(v?.findings)
        ? v.findings
        : Array.isArray(v?.issues)
          ? v.issues
          : null;
    if (!list) continue;
    const out: ReviewFinding[] = [];
    for (const f of list.slice(0, 50)) {
      if (!f || typeof f !== "object") continue;
      const issue = String(f.issue ?? f.message ?? f.problem ?? f.description ?? "").trim();
      if (!issue) continue;
      const line = Math.floor(Number(f.line ?? f.lineNumber ?? 0));
      out.push({
        file: String(f.file ?? f.path ?? "")
          .trim()
          .replace(/^[ab]\//, "")
          .replace(/^\.\//, ""),
        line: Number.isFinite(line) && line > 0 ? line : 0,
        severity:
          SEVERITY[
            String(f.severity ?? "")
              .toLowerCase()
              .trim()
          ] || "medium",
        issue: issue.slice(0, 800),
      });
    }
    const rank = { high: 0, medium: 1, low: 2 };
    return out.sort((x, y) => rank[x.severity] - rank[y.severity]);
  }
  return null;
}

/** Has a model review what Commit would commit now (what's staged; with nothing staged, every change): it's shown
 *  the diff with the new lines numbered, and answers in JSON with the file, the line, how serious, and what's wrong.
 *  The model is the one the page names, else the one new chats start with. Files the project keeps from the model
 *  are left out; a diff too big is cut (whole files), and the answer says which were left out. */
async function review(root: string, b: any): Promise<GitReview> {
  const id = typeof b?.id === "string" ? b.id.slice(0, 80) : "";
  const asked = String(b?.model || "") || readSettings().ai.defaultModel || "";
  const found = findModel(asked);
  if (!found)
    throw new Bad(
      400,
      asked
        ? `${asked.slice(asked.indexOf("::") + 2)} isn't among the models here. Pick another for reviews in Settings → Code editor → Source control.`
        : "Pick a model for reviews first: Settings → Code editor → Source control (or a model new chats start with, in Settings → Chat).",
    );
  await repoOf(root);
  const st = await status(root),
    staged = st.staged.length > 0;
  const all = staged ? st.staged : st.changes;
  if (!all.length) throw new Bad(400, "There are no changes to review.");
  const shown = all.filter((f) => !keptAway(root, f.path)).slice(0, 400);
  if (!shown.length)
    throw new Bad(
      400,
      "Every changed file is kept from the model (the project's settings), so there's nothing it may look at.",
    );
  const tracked = shown.filter((f) => staged || f.x !== "U"),
    fresh = staged ? [] : shown.filter((f) => f.x === "U");
  const paths = tracked.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]));
  const diff = tracked.length
    ? await git(
        root,
        [
          "diff",
          ...(staged ? ["--cached"] : st.unborn ? [] : ["HEAD"]),
          "--relative",
          "--no-color",
          "--no-ext-diff",
          "-U3",
          "--",
          ...paths,
        ],
        { read: true, loose: true, timeout: 30_000 },
      )
    : null;
  if (diff && !diff.ok) throw why(diff, "Reading the changes");
  const parts = diff ? numbered(diff.out) : [];
  // (A file git doesn't know yet has no diff: all of it is new.)
  for (const f of fresh) {
    let text = "";
    try {
      const full = path.join(root, f.path),
        size = fs.statSync(full).size;
      if (size < 2_000_000) {
        const raw = fs.readFileSync(full);
        if (!raw.subarray(0, 8000).includes(0)) text = lf(raw.toString("utf8")).slice(0, MAX_REVIEW_NEW);
      }
    } catch {
      /* a folder, or gone */
    }
    if (!text) continue;
    const lines = text.split("\n");
    parts.push({
      file: f.path,
      text: `File: ${f.path}\n(a new file)\n@@\n${lines.map((l, i) => `${String(i + 1).padStart(5)} +${l}`).join("\n")}${text.length >= MAX_REVIEW_NEW ? "\n(the rest of the file is left out)" : ""}`,
    });
  }
  if (!parts.length)
    throw new Bad(400, "None of the changes has text to review (only binary files, or files that are empty now).");
  let used = 0,
    cutChars = 0;
  const sent: typeof parts = [],
    left: string[] = [];
  for (const p of parts) {
    if (used + p.text.length <= MAX_REVIEW || !sent.length) {
      const t =
        p.text.length > MAX_REVIEW
          ? `${p.text.slice(0, MAX_REVIEW)}\n(the rest of this file's changes is left out)`
          : p.text;
      sent.push({ file: p.file, text: t });
      used += t.length;
      cutChars += Math.max(0, p.text.length - t.length);
    } else {
      left.push(p.file);
      cutChars += p.text.length;
    }
  }
  const ctrl = new AbortController();
  if (id) {
    reviews.get(id)?.abort();
    reviews.set(id, ctrl);
  }
  let answer;
  try {
    answer = await askModel({
      ...found,
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(300_000)]),
      tools: [],
      onText: () => {},
      onThinking: () => {},
      messages: [
        { role: "system", content: REVIEW_SYSTEM },
        {
          role: "user",
          content: `The ${staged ? "staged changes" : "changes"} to review:\n\n${sent.map((p) => p.text).join("\n\n")}${left.length ? `\n\n(${left.length} more changed file${left.length === 1 ? " is" : "s are"} not shown.)` : ""}\n\nAnswer with the JSON only.`,
        },
      ],
    });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (ctrl.signal.aborted) throw new Bad(499, "The review was stopped.");
    throw new Bad(
      502,
      /abort|timeout/i.test(msg)
        ? `${found.provider.name} took too long to answer. Try again, or pick another model.`
        : /fetch failed|ECONNREFUSED/i.test(msg)
          ? `${found.provider.name} isn't answering (is it running?).`
          : `The review didn't work: ${msg.slice(0, 300)}`,
    );
  } finally {
    if (id && reviews.get(id) === ctrl) reviews.delete(id);
  }
  const findings = findingsOf(answer.text);
  return {
    staged,
    model: found.model,
    files: sent.map((p) => p.file),
    findings,
    left,
    cutChars,
    keptAway: all.length - all.filter((f) => !keptAway(root, f.path)).length,
    ...(findings ? {} : { said: answer.text.trim().slice(0, 6000) }),
  };
}

// ---- For Archmarshal's own tools (server/own/git.ts) -------------------------------------------------------------------
// The same functions as the Source control tab's, so the same refusals and messages apply. Only these doings: nothing
// that throws changes away, resets, deletes a branch, amends, merges or reverts is reachable from here.

/** How many lines each changed file adds and removes: what's staged, and what isn't (by path, as status names them). */
async function lineCounts(root: string): Promise<{ staged: Map<string, string>; changes: Map<string, string> }> {
  await repoOf(root);
  const born = (await git(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { read: true, timeout: 5000 })).ok;
  const read = async (args: string[]) => {
    const r = await git(
      root,
      ["diff", ...args, "--numstat", "--no-renames", "--no-color", "--no-ext-diff", "--relative", "--", "."],
      { read: true, timeout: 30_000 },
    );
    const m = new Map<string, string>();
    for (const line of r.out.split(/\r?\n/)) {
      const [a, d, ...p] = line.split("\t");
      if (p.length) m.set(p.join("\t"), a === "-" ? "binary" : `+${a} -${d}`);
    }
    return m;
  };
  return { staged: born ? await read(["--cached"]) : new Map(), changes: await read([]) };
}

/** A file's diff, bounded: what's staged of it, or what isn't (for a file git doesn't track yet: its start). */
async function fileDiff(root: string, raw: unknown, staged: boolean, max: number): Promise<string> {
  await repoOf(root);
  const { full, rel } = at(root, raw);
  const tracked = (await git(root, ["ls-files", "--error-unmatch", "--", rel], { read: true, timeout: 5000 })).ok;
  if (!tracked && !staged) {
    let text = "";
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) return "";
      const buf = fs.readFileSync(full);
      text = buf.subarray(0, 8000).includes(0) ? "(a binary file)" : lf(buf.toString("utf8"));
    } catch {
      return "";
    }
    return `(a new file, not in git yet)\n${text.length > max ? `${text.slice(0, max)}\n… (${(text.length - max).toLocaleString("en")} more characters)` : text}`;
  }
  const r = await git(
    root,
    ["diff", ...(staged ? ["--cached"] : []), "--no-color", "--no-ext-diff", "--relative", "-U3", "--", rel],
    { read: true, timeout: 30_000 },
  );
  if (!r.ok) throw why(r, "Reading the change");
  const d = lf(r.out);
  return d.length > max
    ? `${d.slice(0, max)}\n… (the rest of the diff is left out: ${(d.length - max).toLocaleString("en")} more characters)`
    : d;
}

/** A commit: who, when, its message, the files it changed, and the diff of those `shown` lets through, bounded. */
async function commitShow(root: string, rawRev: unknown, shown: (path: string) => boolean, max: number) {
  const f = await files(root, new URLSearchParams({ rev: String(rawRev ?? "") }));
  const head = await git(root, ["show", "-s", "--format=%H%x1f%an%x1f%at%x1f%B", f.id], { read: true, timeout: 5000 });
  if (!head.ok) throw new Bad(404, "That commit isn't in this repository.");
  const [id = "", author = "", when = "0", ...msg] = head.out.split("\x1f");
  const ok = f.changes.filter((c) => shown(c.path)).map((c) => c.path);
  let diff = "";
  if (ok.length) {
    const r = await git(
      root,
      [
        "show",
        "--format=",
        "--diff-merges=first-parent",
        "--no-color",
        "--no-ext-diff",
        "--relative",
        "-U2",
        f.id,
        "--",
        ...ok,
      ],
      { read: true, timeout: 30_000 },
    );
    diff = lf(r.out);
    if (diff.length > max)
      diff = `${diff.slice(0, max)}\n… (the rest of the diff is left out: ${(diff.length - max).toLocaleString("en")} more characters)`;
  }
  const m = msg.join("\x1f").trim();
  return {
    id,
    author,
    at: Number(when) * 1000,
    message: m.length > 3000 ? `${m.slice(0, 3000)}…` : m,
    merge: f.merge,
    changes: f.changes,
    diff,
  };
}

/** Stops a review under way (by its id). */
const stopReview = (id: string) => reviews.get(id)?.abort();

const OWN_DOES = {
  stage: (root: string, b: { paths?: string[]; all?: boolean }) => stage(root, b),
  unstage: (root: string, b: { paths?: string[]; all?: boolean }) => unstage(root, b),
  commit: (root: string, b: { message: string }) => commit(root, { message: b.message }),
  branch: (root: string, b: { name: string }) => newBranch(root, { name: b.name }),
  checkout: (root: string, b: { branch: string }) => checkout(root, { branch: b.branch }),
  pull: async (root: string, _b: object) => {
    await repoOf(root);
    return pull(root);
  },
  push: async (root: string, _b: object) => {
    await repoOf(root);
    return push(root, undefined, true);
  },
  stash: (root: string, b: { message?: string }) => stash(root, { message: b.message }),
  pop: (root: string, _b: object) => pop(root),
};
/** One of the doings the own tools may do, one at a time in a repository as the tab's are. */
async function ownDo<K extends keyof typeof OWN_DOES>(
  what: K,
  rawRoot: string,
  b: Parameters<(typeof OWN_DOES)[K]>[1],
): Promise<{ ok: boolean; said?: string }> {
  if (!Object.hasOwn(OWN_DOES, what)) throw new Bad(400, "That isn't done from here.");
  const root = rootOf(rawRoot),
    key = WIN ? root.toLowerCase() : root;
  if (busy.has(key))
    throw new Bad(409, "Git is still doing something else in this repository. Try again when it's done.");
  busy.add(key);
  try {
    return await (OWN_DOES[what] as (r: string, b: unknown) => Promise<{ ok: boolean; said?: string }>)(root, b);
  } finally {
    busy.delete(key);
  }
}

export const gitForOwn = {
  root: rootOf,
  status,
  branches,
  graph,
  lineCounts,
  fileDiff,
  commitShow,
  pushPlan,
  review,
  stopReview,
  do: ownDo,
  /** A refusal of git's (in plain words), as against anything else that went wrong. */
  isRefusal: (e: unknown): e is Error => e instanceof Bad,
};

// ---- The routes -------------------------------------------------------------------------------------------------------

const DOES: Record<string, (root: string, b: any) => Promise<unknown>> = {
  stage,
  unstage,
  stagechange: stageChange,
  discard,
  commit,
  checkout,
  branch: newBranch,
  rename,
  delete: remove,
  merge,
  revert,
  stash,
  pop: (root) => pop(root),
  abort: (root) => abort(root),
  fetch: (root) => fetchAll(root),
  sync: (root) => sync(root),
  push: async (root) => {
    await repoOf(root);
    return push(root);
  },
  pull: async (root) => {
    await repoOf(root);
    return pull(root);
  },
};
/** One doing at a time in a repository: a second click while one runs is told so, not run beside it. */
const busy = new Set<string>();

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  const what = rest.replace(/^\//, "");
  if (method === "GET") {
    const root = rootOf(query.get("root"));
    if (what === "status") reply(200, await status(root));
    else if (what === "branches") reply(200, await branches(root));
    else if (what === "graph") reply(200, await graph(root, query));
    else if (what === "files") reply(200, await files(root, query));
    else return false;
    return true;
  }
  // (It only reads: it doesn't hold up git's doings in the repository, and those don't hold it up.)
  if (method === "POST" && (what === "message" || what === "review" || what === "blame")) {
    try {
      reply(200, await (what === "message" ? message : what === "review" ? review : blame)(rootOf(body?.root), body));
    } catch (e) {
      reply(e instanceof Bad ? e.status : 502, { error: (e as Error).message });
    }
    return true;
  }
  if (method === "POST" && what === "review-stop") {
    const id = typeof body?.id === "string" ? body.id : "";
    reviews.get(id)?.abort();
    reply(200, { ok: true });
    return true;
  }
  if (method !== "POST" || !DOES[what]) return false;
  const root = rootOf(body?.root),
    key = WIN ? root.toLowerCase() : root;
  if (busy.has(key))
    throw new Bad(409, "Git is still doing something else in this repository. Try again when it's done.");
  busy.add(key);
  try {
    reply(200, await DOES[what](root, body));
  } catch (e) {
    if (e instanceof Bad) {
      reply(e.status, { error: e.message, ...(e.code ? { code: e.code } : {}) });
    } else throw e;
  } finally {
    busy.delete(key);
  }
  return true;
}
