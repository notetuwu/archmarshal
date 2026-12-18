// What the history's parts share: a row's height and a lane's width, how many commits a page has, and the props.
import type { GitCommit } from "../../../../shared/code";
import type { GitStatus } from "../../git-types";
import type { Mark, Run } from "../common";

/** A row's height and a lane's width, in pixels: the lines of one row meet those of the next. The graph is drawn as wide
 *  as it is (it scrolls sideways when that's wider than the panel); only a repository gone wild is cut, at MAX_LANES. */
export const H = 24,
  LW = 11,
  MAX_LANES = 160;
export const PAGE = 150;

export interface HistoryProps {
  root: string;
  status: GitStatus;
  gitN: number;
  file: string | null;
  onChange: (path: string, mark: Mark) => void;
  onCommitFile: (file: string, commit: GitCommit) => void;
  run: Run;
  /** What's under way (the head's buttons wait for it). */
  busy: string;
  /** Folded (only the head shows), and folding it; absent: it doesn't fold. */
  open?: boolean;
  onFold?: () => void;
}

export const lx = (col: number) => col * LW + LW / 2 + 2;
