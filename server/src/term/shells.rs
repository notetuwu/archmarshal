// The shells this computer has, as the menu offers them (looked for in shells_found.rs), ssh's program, and small things every part of the terminals
// uses: the error a person sees, and a size kept in bounds.
use crate::base::{Fail, Value, files, js};
use serde::Serialize;
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;

/// The error a person sees (answered 400 by the routes).
pub fn bad(message: impl Into<String>) -> Fail {
    Fail::kind("Bad", message)
}

/// A size from the page: a whole number from 2 to 500, else `or`.
pub fn clamp(n: &Value, or: u16) -> u16 {
    let x = js::number(n);
    if x.is_finite() && x > 0.0 { x.floor().clamp(2.0, 500.0) as u16 } else { or }
}

pub struct Shell {
    pub id: String,
    pub label: String,
    pub file: PathBuf,
    pub args: Vec<String>,
}
/// A shell that reads commands or paths in a way of its own (Linux in WSL, MSYS2, Cygwin, Nushell, fish): a chat runs
/// nothing in a new one of these, and in an open one what it runs can't be judged by this computer's paths.
pub fn apart(id: &str) -> bool {
    id.starts_with("wsl:") || matches!(id, "msys2" | "cygwin" | "nu" | "fish")
}
/// One pick of the menu that opens a new terminal.
#[derive(Clone, Debug, Default, Serialize)]
pub struct TermShell {
    pub id: String,
    pub label: String,
}

thread_local! {
    /// The shells offered in the menu, as found on this computer.
    static FOUND: RefCell<Option<Rc<Vec<Shell>>>> = const { RefCell::new(None) };
}
pub(super) fn env(k: &str) -> String {
    std::env::var(k).unwrap_or_default()
}
pub(super) fn sys_root() -> PathBuf {
    PathBuf::from(std::env::var("SystemRoot").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "C:\\Windows".into()))
}

pub fn shells() -> Rc<Vec<Shell>> {
    if let Some(f) = FOUND.with_borrow(Clone::clone) {
        return f;
    }
    let list = Rc::new(super::shells_found::find());
    FOUND.set(Some(list.clone()));
    list
}
/// Git Bash found through the git on the PATH (git.exe sits in Git's cmd\ or bin\; bash.exe in bin\ or usr\bin\).
pub fn git_bash() -> Option<PathBuf> {
    let path = env("PATH");
    for dir in path.split(if cfg!(windows) { ';' } else { ':' }) {
        if dir.is_empty() || !Path::new(dir).join("git.exe").exists() {
            continue;
        }
        for rel in ["bash.exe", "../bin/bash.exe", "../usr/bin/bash.exe"] {
            let p = files::resolve(Path::new(dir).join(rel));
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

pub fn ssh_exe() -> PathBuf {
    if !cfg!(windows) {
        return "ssh".into();
    }
    let win = sys_root().join("System32").join("OpenSSH").join("ssh.exe");
    if win.exists() { win } else { "ssh".into() }
}
