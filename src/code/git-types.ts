// What the Source control tab and server/code/gitdo.ts say to each other (the server imports these as types only),
// and the page's calls to it. The older reading endpoints (git state, a file's history, a commit's files) are in
// shared/code.ts and server/code/workspace.ts.
import { api, post } from "../api";

/** A changed file, as VS Code's lists show it. `x`: how it differs, as a letter: M changed, A added (staged), D
 *  deleted, R moved, U new and not in git yet (untracked), ! in conflict. */
export interface GitFile { path: string; x: "M" | "A" | "D" | "R" | "U" | "!"; from?: string }

/** GET /api/code/x/gitdo/status?root= */
export interface GitStatus {
  repo: boolean;
  /** The branch ("" when HEAD is detached), and the commit HEAD is on (short; "" when there is no commit yet). */
  branch: string; head: string; detached: boolean; unborn: boolean;
  /** The branch it pulls from and pushes to ("origin/main"), and how many commits each side has that the other hasn't. */
  upstream: string; ahead: number; behind: number; gone?: boolean;
  remotes: string[];
  staged: GitFile[]; changes: GitFile[]; conflicts: GitFile[];
  /** A merge (or rebase, cherry-pick, revert) under way, and the message git prepared for it. */
  doing: "" | "merge" | "rebase" | "cherry-pick" | "revert"; mergeMsg?: string;
  stashes: number;
  /** Changes whenever a branch, a tag or HEAD moves: the graph is read again then. */
  sig: string;
}

/** GET /api/code/x/gitdo/branches?root= */
export interface GitBranch { name: string; remote: boolean; current: boolean; upstream?: string; ahead?: number; behind?: number; gone?: boolean; at: number; subject: string; short: string }
export interface GitBranches { branches: GitBranch[]; tags: string[] }

/** A ref on a commit, as the graph shows it. */
export interface GitRef { name: string; kind: "head" | "branch" | "remote" | "tag" }
/** One commit of the graph: its parents (the lanes are drawn from them) and the refs on it. */
export interface GraphCommit { id: string; parents: string[]; author: string; email: string; at: number; subject: string; body: string; refs: GitRef[]; head?: boolean }
/** GET /api/code/x/gitdo/graph?root=&all=1&skip=&limit=: newest first, in an order where a commit comes before its parents.
 *  `outgoing` and `incoming` (with skip=0): the commits HEAD has that its upstream hasn't, and the other way round. */
export interface GitGraph { commits: GraphCommit[]; more: boolean; outgoing?: string[]; incoming?: string[] }

/** GET /api/code/x/gitdo/files?root=&rev=: the files a commit changed (a merge: against its first parent). */
export interface GitCommitFiles { id: string; merge: boolean; changes: { path: string; git: "M" | "A" | "D" }[] }

/** What a doing answers: what to say, when it worked. */
export interface GitDone { ok: true; said?: string }

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
export const gitStatus = (root: string) => api<GitStatus>(`/api/code/x/gitdo/status?${qs({ root })}`);
export const gitBranches = (root: string) => api<GitBranches>(`/api/code/x/gitdo/branches?${qs({ root })}`);
export const gitFiles = (root: string, rev: string) => api<GitCommitFiles>(`/api/code/x/gitdo/files?${qs({ root, rev })}`);
export const gitGraph = (root: string, all: boolean, skip: number, limit = 120) => api<GitGraph>(`/api/code/x/gitdo/graph?${qs({ root, all: all ? "1" : "0", skip: String(skip), limit: String(limit) })}`);
/** POST /api/code/x/gitdo/<what> with the folder and what else it takes. */
export const gitDo = (root: string, what: string, body: Record<string, unknown> = {}) => post<GitDone>(`/api/code/x/gitdo/${what}`, { root, ...body });
