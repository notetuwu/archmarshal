// Archmarshal's own tools: a project's tests, its source control and a review of its changes. Mainly for a plain chat
// and the conversation's conductor ("did the tests pass?", "what changed in invoices today?", "commit that"): a code
// chat has its shell and git through the harness, so it's given only what it hasn't, the tests and the review.
//
// - Tests (server/code/tests/): the project's command and its last runs, a run now (asked, showing the command: it
//   runs on the computer as the person), stopping one. The command itself is the person's: it's never set or changed
//   here, and a request to is answered with where they do it.
// - Source control, through the Source control tab's own functions (server/code/gitdo/, `gitForOwn`), so the same
//   refusals and messages apply: reading the state, a file's diff, the history and a commit; staging, committing,
//   making and switching a branch, pulling, pushing (only ever to the branch's upstream, named in the question, never
//   forced), stashing and popping. Never offered: throwing changes away, resetting, deleting a branch, amending or
//   any other rewriting of history, merging, anything about credentials.
// - The review the Source control tab offers, by a model (asked first when it sends the diff over the internet and the
//   chat's own model doesn't).
//
// Files the project keeps from the model (its `hide` patterns, as the harness and the review apply them: keptAway) are
// never shown: they're counted, not named, and their diff is refused. Problems (the language servers) live on the page,
// so they aren't here.
import type { Kind, OwnTool } from "../tools";
import { testsStatus, testsRun, testsStop } from "./tests";
import { gitStatus, gitDiff, gitLog, gitShow } from "./read";
import { gitStage, gitUnstage, gitCommit } from "./stage";
import { gitBranch, gitSwitch } from "./branch";
import { gitPull, gitPush, gitStash, gitPop } from "./remote";
import { review } from "./review";

export const gitTools: OwnTool[] = [
  testsStatus,
  testsRun,
  testsStop,
  gitStatus,
  gitDiff,
  gitLog,
  gitShow,
  gitStage,
  gitUnstage,
  gitCommit,
  gitBranch,
  gitSwitch,
  gitPull,
  gitPush,
  gitStash,
  gitPop,
  review,
];

/** For the system prompts: when to use them. A code chat has its own shell and git: only the tests and the review. */
export function gitGuide(kind: Kind): string {
  const tests =
    "A project's tests: their command and last results (tests_status), running them now (tests_run, which answers with the result) and stopping them (tests_stop). The test command is the user's alone: they set it in the project's menu → Tests; never offer to set it. A review of the changes not committed yet by a model (changes_review).";
  if (kind === "code") return tests;
  return `${tests} A project's source control: what changed (git_status), a file's diff (git_diff), the history (git_log), a commit (git_commit_show); staging (git_stage, git_unstage), committing (git_commit, with a message like the recent ones), making or switching a branch (git_branch_make, git_switch), pulling and pushing (git_pull, git_push) and stashing (git_stash, git_stash_pop). Throwing changes away, resetting, deleting branches or rewriting history aren't yours to do: the user does those in the Source control tab.`;
}
