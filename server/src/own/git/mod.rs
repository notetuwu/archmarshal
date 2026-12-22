// Archmarshal's own tools: a project's tests, its source control and a review of its changes. Mainly for a plain chat
// and the conversation's conductor ("did the tests pass?", "what changed in invoices today?", "commit that"): a code
// chat has its shell and git through the harness, so it's given only what it hasn't, the tests and the review.
//
// - Tests (code::tests_run): the project's command and its last runs, a run now (asked, showing the command: it runs
//   on the computer as the person), stopping one. The command itself is the person's: it's never set or changed here,
//   and a request to is answered with where they do it.
// - Source control, through the Source control tab's own functions (code::gitdo::own), so the same refusals and
//   messages apply: reading the state, a file's diff, the history and a commit; staging, committing, making and
//   switching a branch, pulling, pushing (only ever to the branch's upstream, named in the question, never forced),
//   stashing and popping. Never offered: throwing changes away, resetting, deleting a branch, amending or any other
//   rewriting of history, merging, anything about credentials.
// - The review the Source control tab offers, by a model (asked first when it sends the diff over the internet and
//   the chat's own model doesn't).
//
// Files the project keeps from the model (its `hide` patterns, as the harness and the review apply them: kept_away)
// are never shown: they're counted, not named, and their diff is refused. Problems (the language servers) live on the
// page, so they aren't here.
mod branch;
mod commit;
pub(crate) mod common;
mod history;
mod read;
mod remote;
mod review;
mod stage;
mod stash;
mod test_words;
mod tests;

use super::Kind;
use super::tools::OwnTool;

pub fn tools() -> Vec<OwnTool> {
    vec![
        tests::status(),
        tests::run_now(),
        tests::stop(),
        read::status(),
        read::diff(),
        history::log(),
        history::show(),
        stage::stage(),
        stage::unstage(),
        commit::commit(),
        branch::make(),
        branch::switch(),
        remote::pull(),
        remote::push(),
        stash::stash(),
        stash::pop(),
        review::review(),
    ]
}

/// For the system prompts: when to use them. A code chat has its own shell and git: only the tests and the review.
pub fn git_guide(kind: Kind) -> String {
    let tests = "A project's tests: their command and last results (tests_status), running them now (tests_run, which answers with the result) and stopping them (tests_stop). The test command is the user's alone: they set it in the project's menu → Tests; never offer to set it. A review of the changes not committed yet by a model (changes_review).";
    if kind == Kind::Code {
        return tests.into();
    }
    format!(
        "{tests} A project's source control: what changed (git_status), a file's diff (git_diff), the history (git_log), a commit (git_commit_show); staging (git_stage, git_unstage), committing (git_commit, with a message like the recent ones), making or switching a branch (git_branch_make, git_switch), pulling and pushing (git_pull, git_push) and stashing (git_stash, git_stash_pop). Throwing changes away, resetting, deleting branches or rewriting history aren't yours to do: the user does those in the Source control tab."
    )
}

#[cfg(test)]
mod own_tests;
