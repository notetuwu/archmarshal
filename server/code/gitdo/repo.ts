// Where a folder lies in its repository, and what the repository is in the middle of (a merge, a rebase, …).
import fs from "node:fs";
import path from "node:path";
import type { GitFile, GitStatus } from "../../../src/code/git-types";
import { Bad, git } from "./run";
import { why } from "./said";

interface Repo {
  prefix: string;
  gitDir: string;
}
/** Where the folder lies in its repository ("" at its top, "sub/dir/" below) and its git folder. Not one: refused. */
export async function repoOf(root: string): Promise<Repo> {
  const r = await git(root, ["rev-parse", "--show-prefix", "--absolute-git-dir"], { timeout: 5000, read: true });
  if (r.missing) throw why(r, "That");
  if (!r.ok) throw new Bad(400, "This folder isn't a git repository.");
  const [prefix = "", gitDir = ""] = r.out.split(/\r?\n/);
  return { prefix, gitDir };
}
export async function tryRepo(root: string): Promise<Repo | null> {
  try {
    return await repoOf(root);
  } catch (e) {
    if (e instanceof Bad && /isn't a git repository/.test(e.message)) return null;
    throw e;
  }
}

export function doingOf(gitDir: string): GitStatus["doing"] {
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

export const LETTER: Record<string, GitFile["x"]> = { M: "M", T: "M", A: "A", D: "D", R: "R", C: "A" };
