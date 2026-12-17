// What the Source control tab and server/code/gitdo.ts say to each other (the server imports these as types only),
// and the page's calls to it. The older reading endpoints (git state, a file's history, a commit's files) are in
// shared/code.ts and server/code/workspace.ts.
import { api, post } from "../api";

/** A changed file, as VS Code's lists show it. `x`: how it differs, as a letter: M changed, A added (staged), D
 *  deleted, R moved, U new and not in git yet (untracked), ! in conflict. */
export interface GitFile {
  path: string;
  x: "M" | "A" | "D" | "R" | "U" | "!";
  from?: string;
}

/** GET /api/code/x/gitdo/status?root= */
export interface GitStatus {
  repo: boolean;
  /** The branch ("" when HEAD is detached), and the commit HEAD is on (short; "" when there is no commit yet). */
  branch: string;
  head: string;
  detached: boolean;
  unborn: boolean;
  /** The branch it pulls from and pushes to ("origin/main"), and how many commits each side has that the other hasn't. */
  upstream: string;
  ahead: number;
  behind: number;
  gone?: boolean;
  remotes: string[];
  staged: GitFile[];
  changes: GitFile[];
  conflicts: GitFile[];
  /** A merge (or rebase, cherry-pick, revert) under way, and the message git prepared for it. */
  doing: "" | "merge" | "rebase" | "cherry-pick" | "revert";
  mergeMsg?: string;
  stashes: number;
  /** Changes whenever a branch, a tag or HEAD moves: the graph is read again then. */
  sig: string;
}

/** GET /api/code/x/gitdo/branches?root= */
export interface GitBranch {
  name: string;
  remote: boolean;
  current: boolean;
  upstream?: string;
  ahead?: number;
  behind?: number;
  gone?: boolean;
  at: number;
  subject: string;
  short: string;
}
export interface GitBranches {
  branches: GitBranch[];
  tags: string[];
}

/** A ref on a commit, as the graph shows it. */
export interface GitRef {
  name: string;
  kind: "head" | "branch" | "remote" | "tag";
}
/** One commit of the graph: its parents (the lanes are drawn from them) and the refs on it. */
export interface GraphCommit {
  id: string;
  parents: string[];
  author: string;
  email: string;
  at: number;
  subject: string;
  body: string;
  refs: GitRef[];
  head?: boolean;
}
/** GET /api/code/x/gitdo/graph?root=&all=1&skip=&limit=: newest first, in an order where a commit comes before its parents.
 *  `outgoing` and `incoming` (with skip=0): the commits HEAD has that its upstream hasn't, and the other way round. */
export interface GitGraph {
  commits: GraphCommit[];
  more: boolean;
  outgoing?: string[];
  incoming?: string[];
}

/** GET /api/code/x/gitdo/files?root=&rev=: the files a commit changed (a merge: against its first parent). */
export interface GitCommitFiles {
  id: string;
  merge: boolean;
  changes: { path: string; git: "M" | "A" | "D" }[];
}

/** What a doing answers: what to say, when it worked. */
export interface GitDone {
  ok: true;
  said?: string;
}

/** A commit that last changed some lines of a file (blame). `mine`: its author is git's user.name here. */
export interface BlameCommit {
  id: string;
  author: string;
  email: string;
  at: number;
  subject: string;
  message: string;
  mine?: boolean;
}
/** POST /api/code/x/gitdo/blame {path, text}: for each line of the text (from the first), the commit that last
 *  changed it as an index into `commits`, or -1 for a line not committed yet. `none`: git has no commit of the file. */
export interface GitBlame {
  commits: BlameCommit[];
  lines: number[];
  none?: boolean;
}

/** One thing a review found: the file (as Source control names it), the line in the file as it is now (0: none
 *  given), how serious, and what's wrong. */
export interface ReviewFinding {
  file: string;
  line: number;
  severity: "high" | "medium" | "low";
  issue: string;
}
/** POST /api/code/x/gitdo/review {id, model}: what the model found in the staged changes (or in every change when
 *  nothing is staged). `files`: those it was shown; `left`: files cut because the diff was too big; `keptAway`: how
 *  many files the project keeps from the model; `said`: what it answered when that wasn't the JSON asked for. */
export interface GitReview {
  staged: boolean;
  model: string;
  files: string[];
  findings: ReviewFinding[] | null;
  left: string[];
  cutChars: number;
  keptAway: number;
  said?: string;
}

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
export const gitStatus = (root: string) => api<GitStatus>(`/api/code/x/gitdo/status?${qs({ root })}`);
export const gitBranches = (root: string) => api<GitBranches>(`/api/code/x/gitdo/branches?${qs({ root })}`);
export const gitFiles = (root: string, rev: string) =>
  api<GitCommitFiles>(`/api/code/x/gitdo/files?${qs({ root, rev })}`);
export const gitGraph = (root: string, all: boolean, skip: number, limit = 120) =>
  api<GitGraph>(
    `/api/code/x/gitdo/graph?${qs({ root, all: all ? "1" : "0", skip: String(skip), limit: String(limit) })}`,
  );
/** POST /api/code/x/gitdo/<what> with the folder and what else it takes. */
export const gitDo = (root: string, what: string, body: Record<string, unknown> = {}) =>
  post<GitDone>(`/api/code/x/gitdo/${what}`, { root, ...body });
/** Who last changed each line of a file whose text is `text` now (the editor's, saved or not). */
export const gitBlame = (root: string, path: string, text: string) =>
  post<GitBlame>("/api/code/x/gitdo/blame", { root, path, text });
/** Asks a model to review the changes; `signal` stops it, and the server is told so the model doesn't go on. */
export async function gitReview(root: string, model: string, signal: AbortSignal): Promise<GitReview> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const stop = () => {
    fetch("/api/code/x/gitdo/review-stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      keepalive: true,
    }).catch(() => {});
  };
  signal.addEventListener("abort", stop);
  try {
    return await api<GitReview>("/api/code/x/gitdo/review", {
      method: "POST",
      body: JSON.stringify({ root, id, model }),
      signal,
    });
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
