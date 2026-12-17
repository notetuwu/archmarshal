// What a chat in "Keep going" (CodeAllow "loop", shared/loops) may do without asking. It runs unattended in a copy of
// its own, so the usual work there is never asked: reading, changing files, the project's own tools (package managers,
// node, python, cargo, build and test runners), git that stays on this computer, starting the app here. Anything that
// leaves the copy or this computer, or changes the computer itself, is asked first, and the run waits for the answer.
// Claude Code's own judgement of that doesn't run with a local model, so this is ours.
//
// It is a reading of the command's text, not a sandbox: a program of the project (node -e "…", npm test, ./build.sh)
// can do whatever its code does, as it could when the person runs it themselves; and a link inside the copy that
// points outside it isn't seen. What it does see: every program named in a command (through &&, ;, |, bash -c,
// cmd /c, powershell -c, find -exec, xargs), every path and address given to them, every redirect. What it can't read
// with certainty ($(…), backticks, a variable in a path, a program it doesn't know) is asked.
//
// "Edit automatically" (CodeAllow "edits") is judged here too, more loosely (`attended`): the person is at the chat and
// it works in the project's own folder, so it is asked only what is risky, as Claude Code's own auto mode does. There
// reading goes anywhere but where keys and sign-ins are kept; the web may be read (searching, fetching, git fetch and
// pull, gh's looks); a command inside a command ($(…)) is read as the command it is; and a value only known when it
// runs ($NAME) is fine for a program that reads or is the project's own tool. Still asked there: sending or publishing
// (git push, a POST to another computer, deploys), throwing away work that isn't committed (git reset --hard, git
// clean, git checkout .), changing anything outside the chat's folders or the computer itself, administrator rights,
// ending programs by name, opening windows, and a program it doesn't know.
//
// All of it is pure (nothing is run or read from disk): tests.rs.
//
// The parts: types.rs (what it's given and answers), paths.rs, urls.rs and npath (where a path lies), parse*.rs (a
// command's text as words and parts), words.rs (programs by what they do), judge.rs and judge_text.rs (the answers),
// part.rs and command.rs (one part of a command), program.rs with wrappers.rs, readers.rs with sed.rs, git.rs,
// net.rs, shells.rs, packages.rs and runner.rs (one program), plan.rs and git_looks.rs (plan mode), ends_others.rs
// (ending programs by name).

/// JavaScript's \s, as the inside of a class (Rust's \s takes U+0085 too, JavaScript's doesn't).
macro_rules! sp {
    () => {
        r"\t\n\x0B\f\r \xA0\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}"
    };
}

mod args;
mod command;
mod ends_others;
mod git;
mod git_looks;
mod judge;
mod judge_text;
mod net;
pub(crate) mod npath;
mod packages;
mod parse;
mod parse_marks;
mod parse_quotes;
mod parse_state;
mod parse_text;
mod part;
mod paths;
mod plan;
mod program;
mod readers;
mod runner;
mod sed;
mod shells;
#[cfg(test)]
mod tests;
mod types;
pub(crate) mod urls;
mod words;
mod wrappers;

pub use ends_others::ends_others;
pub use judge::{judge, judge_command, judge_look};
pub use paths::is_local_url;
pub use types::{PolicyCtx, Shell, Verdict};

/// The text as a pattern with JavaScript's /i (without u) sees it, for Rust's (?i): there ſ (U+017F) is s and the
/// Kelvin sign (U+212A) is k, in JavaScript neither is. Each becomes a sign of the same length that is no letter, so
/// a match's places stay those of the text.
pub(crate) fn ci(t: &str) -> std::borrow::Cow<'_, str> {
    if t.contains(['\u{17F}', '\u{212A}']) {
        t.replace('\u{17F}', "\u{D7}").replace('\u{212A}', "\u{FFFD}").into()
    } else {
        t.into()
    }
}
