// Running a command in a terminal: one at a time, in the folder it was judged for, and the answer the model reads.
// (Typing it and waiting for its end are in run_in.rs.)
use super::helpers::plain;
use super::pick::Shell;
use crate::base::*;
use crate::own::tools::OwnResult;
use crate::shared::term::{TermInfo, TermKind};
use crate::term::{term_output, term_sessions};
use std::cell::RefCell;
use std::collections::HashMap;

/// A command a chat runs right now in a session.
#[derive(Clone, Debug)]
pub struct Running {
    pub command: String,
    pub since: i64,
}
thread_local! {
    /// The commands chats run right now, by session: one at a time in a terminal.
    pub static RUNNING: RefCell<HashMap<String, Running>> = RefCell::default();
    /// The terminals a chat opened for its commands, by chat: the next command without a terminal named goes into one
    /// of them that's free (same shell, still open, nothing running), so a chat keeps one tab rather than one per
    /// command. A second opens only while the first is busy (a long copy left running).
    static OWN: RefCell<HashMap<String, Vec<String>>> = RefCell::default();
}
pub fn running(id: &str) -> Option<Running> {
    RUNNING.with_borrow(|r| r.get(id).cloned())
}

pub fn free_own(chat_id: &str, shell_id: &str) -> Option<TermInfo> {
    let open = term_sessions();
    let ids: Vec<String> = OWN
        .with_borrow(|o| o.get(chat_id).cloned())
        .unwrap_or_default()
        .into_iter()
        .filter(|id| open.iter().any(|s| &s.id == id && s.alive))
        .collect();
    OWN.with_borrow_mut(|o| o.insert(chat_id.to_string(), ids.clone()));
    ids.iter()
        .filter_map(|id| open.iter().find(|s| &s.id == id))
        .find(|s| s.kind == TermKind::Local && s.shell.as_deref() == Some(shell_id) && busy(s).is_empty())
        .cloned()
}
pub fn note_own(chat_id: &str, s: &TermInfo) {
    OWN.with_borrow_mut(|o| o.entry(chat_id.to_string()).or_default().push(s.id.clone()));
}
/// The command, first going to `folder` (a terminal used before may have moved on): it runs where it was judged.
pub fn in_folder(command: &str, shell: Shell, folder: &str) -> String {
    match shell {
        Shell::Ps => format!("Set-Location -LiteralPath '{}'; {command}", folder.replace('\'', "''")),
        Shell::Cmd => format!("cd /d \"{folder}\" && {command}"),
        Shell::Posix => format!("cd '{}' && {command}", folder.replace('\'', "'\\''")),
    }
}

/// Why the terminal can't be typed into now ("" when it can): a command of a chat still runs in it, or it waits for a
/// password or an answer (an SSH session at its question: the person answers that, not a command).
pub fn busy(s: &TermInfo) -> String {
    if let Some(r) = running(&s.id) {
        return format!(
            "A command of a chat still runs in it ({}, for {} s): wait for it (terminal_read), or ask the user to stop it there (Ctrl+C).",
            js::cut(&r.command, 80),
            js::num(((js::now() - r.since) as f64 / 1000.0).round())
        );
    }
    let all = plain(&term_output(&s.id).unwrap_or_default());
    let last = all.trim_end().split('\n').next_back().unwrap_or("").to_string();
    if re!(r"(?i)(password|passphrase|pin)[^\n]*:\s*$").is_match(&last) {
        return "It waits for a password: the user types that in the terminal (the drawer at the bottom), never a chat."
            .into();
    }
    if re!(r"(?i)\((yes/no|y/n)[^)]*\)\??\s*:?\s*$").is_match(&last) {
        return "It waits for the user's answer to a question in it: they answer that in the terminal (the drawer at the bottom).".into();
    }
    String::new()
}

/// What the person is asked: the command whole, on a line of its own, and where it runs.
pub fn question(head: &str, command: &str, why: &str) -> String {
    let more = if why.is_empty() {
        String::new()
    } else {
        format!("\n\n(Code mode's Auto would ask about it too: {}.)", why.strip_suffix('.').unwrap_or(why))
    };
    format!("{head}\n\n{command}{more}")
}

/// What a command did: whether it ended (and said it succeeded), and what it printed.
#[derive(Clone, Debug, Default)]
pub struct Ran {
    pub ended: bool,
    pub ok: Option<bool>,
    pub out: String,
}
pub fn answer(s: &TermInfo, command: &str, r: &Ran, seconds: i64) -> OwnResult {
    let name = format!("\"{}\" (id {})", s.title, s.id);
    let printed =
        if r.out.is_empty() { "It printed nothing.".to_string() } else { format!("What it printed:\n{}", r.out) };
    if !r.ended {
        return OwnResult::text(format!(
            "{command} is still running in the terminal {name} after {seconds} s: it was left running there. {printed}\n\nterminal_read shows what it prints from now on; the user can stop it in the terminal (Ctrl+C) or close the terminal. Tell them it's still running."
        ));
    }
    let said = match r.ok {
        Some(false) => "; it said it failed",
        Some(true) => "; it said it succeeded",
        None => "",
    };
    OwnResult::text(format!("Ran {command} in the terminal {name}{said}. {printed}"))
}
