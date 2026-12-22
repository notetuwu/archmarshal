// Archmarshal's own tools: its terminals (crate::term, the drawer at the bottom of the page and the ones kept in the
// left bar). Seeing them, opening one (a shell in a folder, or a kept one, SSH included), keeping a shell in the left
// bar, running a command in one and reading what it printed.
//
// A command is asked with the command itself and where it runs (the folder, or the other computer by name for SSH),
// unless the chat's mode lets it through (a code chat's own mode too): Auto a new shell's command that code mode's
// reading finds nothing against (changing files only in the chat's own folder), and in an open terminal, SSH
// included, one it finds only reads; Bypass any. Before it's asked it goes through code mode's reading
// (code/policy/): what is refused there in every mode (ending programs by their name) is refused here; what code
// mode's Auto would ask about is said in the question. A command that doesn't end within its time is left running,
// and the answer says so.
//
// Never offered: making or changing an SSH terminal, its address, user, keys or passwords (term-secrets.json is never
// read here); a second way to run commands for a code chat, which has its own shell (so "code" runs commands only in a
// terminal of the drawer it names, one the user told it to work in, an SSH one say).
mod command;
mod deletes;
mod helpers;
mod judge;
mod list;
mod open;
mod pick;
mod run;
mod run_in;

use super::Kind;
pub use helpers::plain;
pub use judge::{auto_runs, judged};
pub use pick::Shell;
pub use run_in::run_in;

pub fn tools() -> Vec<super::tools::OwnTool> {
    vec![list::list(), open::open(), open::keep(), command::run_tool(), command::read()]
}

/// When to use them, for the system prompt of a chat of `kind`.
pub fn terminals_guide(kind: Kind) -> String {
    if kind == Kind::Code {
        "Its terminals: see the drawer's and the left bar's (terminals_list), open one for the user (terminal_open), keep a shell in a folder in the left bar (terminal_keep). Run commands with your own shell tool, not in these; only when the user tells you to work in one of them (an SSH terminal to a server, say) run commands there with terminal_run (terminal: its name or id) and read it with terminal_read.".into()
    } else {
        "Its terminals: see them (terminals_list), open one (terminal_open), run a command in one and read what it printed (terminal_run, for anything a command can do, like a curl, or opening a page in the user's browser with Start-Process 'https://…'; never say you can't run commands; terminal_read for one left running), keep a shell in a folder in the left bar (terminal_keep). Passwords, SSH addresses and keys are the user's: never ask for them, type them or keep them.".into()
    }
}
