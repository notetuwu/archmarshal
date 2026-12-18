// The shells this computer has (as the menu offers them), ssh's program, and small things every part of the terminals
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
    pub id: &'static str,
    pub label: String,
    pub file: PathBuf,
    pub args: &'static [&'static str],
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
fn env(k: &str) -> String {
    std::env::var(k).unwrap_or_default()
}
fn sys_root() -> PathBuf {
    PathBuf::from(std::env::var("SystemRoot").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "C:\\Windows".into()))
}

pub fn shells() -> Rc<Vec<Shell>> {
    if let Some(f) = FOUND.with_borrow(Clone::clone) {
        return f;
    }
    let list = Rc::new(find());
    FOUND.set(Some(list.clone()));
    list
}
fn find() -> Vec<Shell> {
    let mut list = vec![];
    if cfg!(windows) {
        let sys = sys_root();
        let ps = sys.join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
        if ps.exists() {
            list.push(Shell { id: "powershell", label: "PowerShell".into(), file: ps, args: &[] });
        }
        // (PowerShell 7, when it's installed: where it usually lands.)
        let pwsh = ["ProgramFiles", "ProgramFiles(x86)"]
            .iter()
            .map(|k| Path::new(&env(k)).join("PowerShell").join("7").join("pwsh.exe"))
            .find(|p| p.exists());
        if let Some(file) = pwsh {
            list.push(Shell { id: "pwsh", label: "PowerShell 7".into(), file, args: &[] });
        }
        // (Git Bash: where it usually lands, or next to the git that's on the PATH.)
        let bash = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
            .iter()
            .map(|k| Path::new(&env(k)).join("Git").join("bin").join("bash.exe"))
            .find(|p| p.exists())
            .or_else(git_bash);
        if let Some(file) = bash {
            list.push(Shell { id: "gitbash", label: "Git Bash".into(), file, args: &["--login"] });
        }
        let cmd = sys.join("System32").join("cmd.exe");
        if cmd.exists() {
            list.push(Shell { id: "cmd", label: "Command Prompt".into(), file: cmd, args: &[] });
        }
    } else {
        let file = Some(env("SHELL")).filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/bash".into());
        let label = file.rsplit('/').next().filter(|s| !s.is_empty()).unwrap_or("Shell").to_string();
        list.push(Shell { id: "shell", label, file: file.into(), args: &[] });
    }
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
