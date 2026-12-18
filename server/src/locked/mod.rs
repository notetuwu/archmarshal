// Programs of Archmarshal's own that handle what strangers send, each in a process that's locked down, so that a mistake
// in one (or in a library that reads pictures) doesn't hand over the computer:
//   guest      answers the internet for shared folders (share/front.rs)
//   pictures   turns pictures, guests' uploads among them, into small JPEGs (drive's pictures)
// It's this same program, `archmarshal --locked <name>`, with nothing but that running. It opens no file, no connection
// and no program: what it needs comes over its input, what it has to say goes over its output (and its errors are
// written to Archmarshal's log). The locks, by system (win.rs, unix.rs):
//   Windows  a restricted token (no privileges; only what's open to everyone, so not the person's own files), low
//            integrity (Windows refuses to let it change anything of the person's), an AppContainer with no
//            capabilities (no network at all, this computer's own addresses included: win_box.rs), no console, a job (its memory, one process,
//            killed with Archmarshal, no clipboard or desktop), mitigations (no child processes, no code made at run
//            time, no extension points, only Microsoft's DLLs), only its pipes inherited, an environment of nothing but
//            SystemRoot, and a working folder it can't write
//   Linux    no new privileges, limits (memory, no files written, few open), Landlock (no file opened at all, no TCP)
//            and a seccomp filter (no program started, no socket) where the kernel has them
//   macOS    limits, and the system's "pure computation" sandbox profile
// They end when Archmarshal ends.
#[cfg(test)]
mod tests;
#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod win;
#[cfg(windows)]
mod win_box;
#[cfg(windows)]
mod win_pipes;
#[cfg(windows)]
mod win_token;

use crate::base::*;
use std::cell::{Cell, RefCell};
use std::path::Path;

/// The programs that handle what strangers send, each locked down.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Program {
    Guest,
    Pictures,
}
impl Program {
    fn name(self) -> &'static str {
        match self {
            Program::Guest => "guest",
            Program::Pictures => "pictures",
        }
    }
}
thread_local! {
    static LOW: Cell<Option<bool>> = const { Cell::new(None) };
}
/// Whether the last one started could be locked by the system (None: none yet): Settings → Sharing says so if not.
pub fn locked_low() -> Option<bool> {
    LOW.get()
}
/// `archmarshal --locked <name>`: runs one, inside its lock. Never answers.
pub fn main(name: &str) -> ! {
    #[cfg(unix)]
    unix::lock_self();
    match name {
        "guest" => crate::share::guest_main(),
        "pictures" => crate::drive::pictures_main(),
        _ => {
            eprintln!("No locked program is called {name:?}.");
            std::process::exit(2)
        }
    }
    std::process::exit(0)
}

#[derive(Clone, Debug)]
pub struct LockOpts {
    /// For its own data, in MB.
    pub memory: u64,
}
/// One that runs. It can open no file, no connection and no program: what it needs comes over its input, what it has to
/// say goes over its output.
pub struct Locked {
    pub pid: u32,
    pipes: RefCell<Option<(tokio::process::ChildStdin, tokio::process::ChildStdout)>>,
    over: Signal,
    /// Ended by Archmarshal (not by itself).
    killed: Rc<Cell<bool>>,
    #[cfg(windows)]
    process: std::sync::Arc<win_token::Owned>,
    #[cfg(windows)]
    _job: win_token::Owned,
}
impl Locked {
    /// Its input and output, once.
    pub fn pipes(&self) -> Option<(tokio::process::ChildStdin, tokio::process::ChildStdout)> {
        self.pipes.take()
    }
    pub fn running(&self) -> bool {
        !self.over.aborted()
    }
    /// Until it has ended.
    pub async fn ended(&self) {
        self.over.wait().await
    }
    /// Ends it at once (`ended` says when it has).
    pub fn kill(&self) {
        self.killed.set(true);
        #[cfg(windows)]
        win::kill(&self.process);
        #[cfg(unix)]
        // SAFETY: a signal to the process this started (it's waited for, so its number isn't another's yet).
        unsafe {
            if !self.over.aborted() {
                libc::kill(self.pid as i32, libc::SIGKILL);
            }
        }
    }
}
#[cfg(test)]
thread_local! {
    /// Tests: the program the real helpers are started from (a test program can't be one: libtest writes on its output).
    pub static TEST_EXE: RefCell<Option<std::path::PathBuf>> = const { RefCell::new(None) };
}
pub async fn start_locked(program: Program, o: LockOpts) -> Res<Rc<Locked>> {
    #[cfg(test)]
    if let Some(exe) = TEST_EXE.with_borrow(Clone::clone) {
        return start_as(&exe, &["--locked", program.name()], program.name(), o);
    }
    let exe = std::env::current_exe()?;
    start_as(&exe, &["--locked", program.name()], program.name(), o)
}

/// Starts `exe` with `args` locked (tests start a probe of their own this way); its errors are logged as `name`'s.
pub fn start_as(exe: &Path, args: &[&str], name: &str, o: LockOpts) -> Res<Rc<Locked>> {
    // (Its own data, and what the program itself takes besides.)
    let memory = o.memory + 128;
    #[cfg(windows)]
    let (locked, stderr, wait) = {
        let s = win::spawn(exe, args, memory)?;
        LOW.set(Some(s.low));
        let process = std::sync::Arc::new(s.process);
        let pipes = (tokio::process::ChildStdin::from_std(s.stdin)?, tokio::process::ChildStdout::from_std(s.stdout)?);
        let locked = Locked {
            pid: s.pid,
            pipes: RefCell::new(Some(pipes)),
            over: Signal::new(),
            killed: Rc::default(),
            process: process.clone(),
            _job: s.job,
        };
        (locked, s.stderr, move || win::wait(&process))
    };
    #[cfg(unix)]
    let (locked, stderr, wait) = {
        let (mut child, low) = unix::spawn(exe, args, memory)?;
        LOW.set(Some(low));
        let (Some(i), Some(out), Some(err)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            bail!("The locked program has no pipes.")
        };
        let pipes = (tokio::process::ChildStdin::from_std(i)?, tokio::process::ChildStdout::from_std(out)?);
        let locked =
            Locked { pid: child.id(), pipes: RefCell::new(Some(pipes)), over: Signal::new(), killed: Rc::default() };
        (locked, err, move || child.wait().ok().and_then(|s| s.code()).map_or(-1, i64::from))
    };
    let locked = Rc::new(locked);
    let over = locked.over.clone();
    let (log_name, killed) = (name.to_string(), locked.killed.clone());
    go(async move {
        let code = heavy(wait).await.unwrap_or(0);
        if code != 0 && !killed.get() {
            eprintln!("[locked] {log_name} ended ({code:#x}).");
        }
        over.abort("ended");
    });
    let name = name.to_string();
    go(async move {
        use tokio::io::AsyncBufReadExt;
        let Ok(err) = tokio::process::ChildStderr::from_std(stderr) else { return };
        let mut lines = tokio::io::BufReader::new(err).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            eprintln!("[{name}] {}", js::cut(l.trim_end(), 2000));
        }
    });
    Ok(locked)
}
