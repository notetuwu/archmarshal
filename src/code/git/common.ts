// What the Source control tab's parts share: the kinds of change and their words, what's under way during a merge,
// rebase, cherry-pick or revert, the props GitPanels gets, a review's state, and how a git doing is run.
import type { GitCommit, GitState } from "../../../shared/code";
import type { GitFile, GitReview } from "../git-types";

export type Mark = "M" | "A" | "D";
/** How the older parts of the view name a change (what onChange shows). */
export const markOf = (x: GitFile["x"]): Mark => (x === "D" ? "D" : x === "A" || x === "U" || x === "R" ? "A" : "M");
/** A change's letter, in words (the keys written out, so the check script sees them). */
export const X_KEY: Record<GitFile["x"], string> = {
  M: "git.file.modified",
  A: "git.file.added",
  D: "git.file.deleted",
  R: "git.file.renamed",
  U: "git.file.untracked",
  "!": "git.file.conflict",
};
/** Untracked files that are discarded go to the Recycle Bin on Windows (server/code/gitdo/). */
export const BIN = /Windows/.test(navigator.userAgent);
/** What's under way while a merge, rebase, cherry-pick or revert is (one whole sentence per kind). */
export const DOING_KEY = {
  merge: "git.doing.merge",
  rebase: "git.doing.rebase",
  "cherry-pick": "git.doing.cherryPick",
  revert: "git.doing.revert",
} as const;
export const ABORT_KEY = {
  merge: "git.abort.merge",
  rebase: "git.abort.rebase",
  "cherry-pick": "git.abort.cherryPick",
  revert: "git.abort.revert",
} as const;
export const ABORT_CONFIRM_KEY = {
  merge: "git.abort.mergeConfirm",
  rebase: "git.abort.rebaseConfirm",
  "cherry-pick": "git.abort.cherryPickConfirm",
  revert: "git.abort.revertConfirm",
} as const;
/** As many files of a group are listed at first. */
export const MANY = 300;

export interface GitPanelsProps {
  root: string;
  git: GitState | null;
  /** A number that changes whenever git's state did (what's shown is read again). */
  gitN: number;
  /** The file that's open (the history can be its own), if one is. */
  file: string | null;
  /** Shows what changed in a file since the last commit. */
  onChange: (path: string, mark: Mark) => void;
  /** Shows what a commit changed in a file. */
  onCommitFile: (file: string, commit: GitCommit) => void;
  /** Opens a file to edit (a changed file's "open" button; without it there is none). */
  onOpen?: (path: string) => void;
  /** Opens a file at a line (what a review found; without it, the file is opened as `onOpen` does). */
  onOpenAt?: (path: string, line: number) => void;
  /** It has the side bar's Source control tab to itself: the whole view, filling the pane. Without it, the two parts
   *  that fold (another folder of a project, under its tree). */
  pane?: boolean;
  /** A short note for the person (a toast): what was committed, pushed, thrown away. */
  say?: (text: string, ok?: boolean) => void;
  /** The folder's files that are open with changes not saved yet (a commit takes them as they are on disk: said). */
  unsaved?: string[];
}

/** The review of the changes by a model: under way, or what it found (or why it couldn't). */
export interface Rev {
  working: boolean;
  staged: boolean;
  r?: GitReview;
  error?: string;
  stopped?: boolean;
}

/** Why the branch picker is open. */
export type PickMode = "switch" | "merge" | "delete" | "from" | "name" | "rename";
/** Runs a doing (GitPanels' `run`): true when it worked, else why not (said under the message box, unless `unless`
 *  matches it: the caller says it itself). */
export type Run = (
  what: string,
  body: Record<string, unknown>,
  doing: string,
  o?: { unless?: RegExp },
) => Promise<true | string>;
