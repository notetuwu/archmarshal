// Reading a repository: its status (the branch, staged / changed / conflicted files) and its branches and tags.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { GitBranch, GitBranches, GitFile, GitStatus } from "../../../src/code/git-types";
import { git } from "./run";
import { why } from "./said";
import { repoOf, tryRepo, doingOf, LETTER } from "./repo";

// ---- Reading ----------------------------------------------------------------------------------------------------------

export async function status(root: string): Promise<GitStatus> {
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

export async function branches(root: string): Promise<GitBranches> {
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
