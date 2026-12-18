// The harness's processes: started without a window in a group of their own, written to a line at a time, read line
// by line, ended with everything they started; all of them when the server ends (end_all).
use super::models::Env;
use super::split_lines::split_lines;
use crate::base::*;
use std::cell::RefCell;
use std::collections::HashSet;
use std::process::Stdio;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, ChildStderr, ChildStdout};
use tokio::sync::mpsc;

/// The session to go on with isn't there (it was made with another model's config, or cleaned away).
pub const NO_SESSION: &str = "NoSession";

thread_local! {
    /// The harnesses running now: ended with the server (a restart while it works would leave them behind, still at it).
    static RUNNING: RefCell<HashSet<u32>> = RefCell::new(HashSet::new());
}
/// Ends every harness still running, with what it started. For the server's end.
pub fn end_all() {
    for pid in RUNNING.take() {
        proc::kill_tree(pid);
    }
}

/// What's written to the harness: one JSON value a line, in order. Clones are the same input.
#[derive(Clone, Default)]
pub struct Input(Rc<RefCell<Option<mpsc::UnboundedSender<String>>>>);
impl Input {
    pub fn write(&self, v: &Value) {
        if let Some(tx) = &*self.0.borrow() {
            let _ = tx.send(format!("{}\n", js::json(v)));
        }
    }
    /// Closes it (what was written before still goes): the harness reads that as its end.
    pub fn end(&self) {
        self.0.borrow_mut().take();
    }
}

/// A harness started.
pub struct Harness {
    pub pid: u32,
    pub input: Input,
    /// It and all it starts (Windows), to end what a stopped command leaves.
    pub job: Option<Rc<job::Job>>,
    child: Child,
    out: ChildStdout,
    err: ChildStderr,
}
/// Starts the harness: `env` is its whole environment.
pub fn start(bin: &str, args: &[String], cwd: &str, env: &Env) -> Res<Harness> {
    let mut c = proc::cmd(bin);
    c.args(args).current_dir(cwd).env_clear().envs(env.iter());
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = proc::own_group(&mut c).spawn()?;
    let pid = child.id().unwrap_or(0);
    let (Some(mut stdin), Some(out), Some(err)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
        proc::kill_tree(pid);
        bail!("its input and output couldn't be opened");
    };
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    go(async move {
        while let Some(line) = rx.recv().await {
            // (Gone: what's left is let go.)
            if stdin.write_all(line.as_bytes()).await.is_err() {
                break;
            }
        }
    });
    RUNNING.with_borrow_mut(|r| r.insert(pid));
    let job = job::Job::of(pid).map(Rc::new);
    Ok(Harness { pid, job, input: Input(Rc::new(RefCell::new(Some(tx)))), child, out, err })
}
/// The last lines of what it said on its errors, at most 4,000 characters of them.
pub fn keep_tail(kept: &mut String, chunk: &[u8]) {
    kept.push_str(&String::from_utf8_lossy(chunk));
    if js::len(kept) > 4000 {
        *kept = js::from(kept, -4000).to_string();
    }
}
/// The last line of its errors that's its own words (not the harness's debug lines).
pub fn last_said(stderr: &str) -> String {
    re!(r"\r?\n")
        .split(stderr)
        .map(js::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("[claude-code:"))
        .last()
        .unwrap_or("")
        .into()
}

impl Harness {
    /// Reads it until it ends: each line it writes is handed to `each`, as it comes. Answers how it ended (its exit
    /// code, None when it was ended) and the end of what it said on its errors.
    pub async fn follow(self, mut each: impl FnMut(&[u8])) -> (Option<i32>, String) {
        let Harness { pid, mut child, mut out, mut err, .. } = self;
        let stderr = Rc::new(RefCell::new(String::new()));
        let errs = {
            let stderr = stderr.clone();
            async move {
                let mut buf = vec![0u8; 8 << 10];
                while let Ok(n @ 1..) = err.read(&mut buf).await {
                    keep_tail(&mut stderr.borrow_mut(), &buf[..n]);
                }
            }
        };
        let outs = async {
            let (mut buf, mut rest) = (vec![0u8; 64 << 10], Vec::new());
            while let Ok(n @ 1..) = out.read(&mut buf).await {
                split_lines(&mut rest, &buf[..n], &mut each);
            }
            if !rest.is_empty() {
                each(&rest);
            }
        };
        tokio::join!(errs, outs);
        let code = child.wait().await.ok().and_then(|s| s.code());
        RUNNING.with_borrow_mut(|r| r.remove(&pid));
        let said = stderr.take();
        (code, said)
    }
}

/// Ends it, unless it has ended already.
pub fn kill_if_running(pid: u32) {
    if RUNNING.with_borrow(|r| r.contains(&pid)) {
        proc::kill_tree(pid);
    }
}
/// Ends it when `signal` is stopped, until `over` is.
pub fn kill_on(signal: Signal, over: Signal, pid: u32) {
    go(async move {
        tokio::select! {
            () = signal.wait() => kill_if_running(pid),
            () = over.wait() => {}
        }
    });
}
/// Done with a harness started outside a turn: its input is closed, and it's ended if it hasn't in 5 seconds.
pub fn end_side(input: &Input, pid: u32) {
    if input.0.borrow().is_none() {
        return;
    }
    input.end();
    after(5000, move || kill_if_running(pid));
}
