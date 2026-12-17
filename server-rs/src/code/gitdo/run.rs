// Running git for the Source control tab: git itself, hidden and never asking, and what it printed. The refusals
// ("Bad" in the TypeScript) are Fails of the kind "GitRefused", with their status and, some, a code.
use super::state::SSH_OWN;
use crate::base::proc::{cmd, kill_tree};
use crate::base::*;
use std::cell::Cell;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};

pub use super::paths::{at, lstat, root_of};

/// A refusal, in plain words, with the status to answer with.
pub fn bad(status: u16, message: impl Into<String>) -> Fail {
    Fail::kind("GitRefused", message).status(status)
}
/// The same with a code the page tells refusals apart by ("unmerged").
pub fn bad_code(status: u16, message: impl Into<String>, code: &str) -> Fail {
    bad(status, message).with(json!({ "code": code }))
}
pub fn is_bad(e: &Fail) -> bool {
    e.is("GitRefused")
}

#[derive(Clone, Debug, Default)]
pub struct Ran {
    pub ok: bool,
    pub out: String,
    pub err: String,
    pub missing: bool,
    pub late: bool,
}
/// How git is run: `input` on its standard input, `timeout` in ms (0: 20 seconds), `read` takes none of git's
/// optional locks, `net` reaches a remote, `loose` without literal paths (which stash needs: with them it leaves new
/// files behind after stashing them).
#[derive(Clone, Copy, Default)]
pub struct G<'a> {
    pub input: Option<&'a str>,
    pub timeout: u64,
    pub read: bool,
    pub net: bool,
    pub loose: bool,
}
/// What's kept of git's output, at most (both together).
const MOST: usize = 24_000_000;
pub const NET: u64 = 120_000;

/// Runs git in the folder, hidden, and gives what it printed and what it complained of. Paths are taken as they are
/// written (a "*" or "[" in a name is that character), git never stops to ask for anything (a password it needs makes
/// it fail, and that is said), and reading takes none of git's optional locks.
pub async fn git<S: AsRef<str>>(root: &str, args: &[S], o: G<'_>) -> Ran {
    let mut c = cmd("git");
    if o.read {
        c.arg("--no-optional-locks");
    }
    if !o.loose {
        c.arg("--literal-pathspecs");
    }
    c.args(["-C", root, "-c", "core.quotepath=off"]);
    if o.net {
        c.args(["-c", "credential.interactive=never"]);
    }
    c.args(args.iter().map(|a| a.as_ref()));
    c.envs([
        ("GIT_TERMINAL_PROMPT", "0"),
        ("GIT_EDITOR", "true"),
        ("GIT_MERGE_AUTOEDIT", "no"),
        ("GCM_INTERACTIVE", "never"),
        ("LC_ALL", "C"),
        ("LANG", "C"),
    ]);
    // (ssh would ask for a passphrase or a new host's key on a terminal nobody sees: it fails instead.)
    let env = |k: &str| std::env::var_os(k).is_some_and(|v| !v.is_empty());
    if o.net && SSH_OWN.get() != Some(true) && !env("GIT_SSH_COMMAND") && !env("GIT_SSH") {
        c.env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes");
    }
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match c.spawn() {
        Ok(ch) => ch,
        Err(e) => {
            let missing = e.kind() == std::io::ErrorKind::NotFound;
            return Ran { err: e.to_string(), missing, ..Ran::default() };
        }
    };
    let pid = child.id().unwrap_or(0);
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let size = Cell::new(0usize);
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let input = o.input.unwrap_or("").as_bytes();
    let ms = if o.timeout == 0 { 20_000 } else { o.timeout };
    let work = async {
        let write = async {
            if let Some(mut i) = stdin {
                // (It may end before reading.)
                let _ = i.write_all(input).await;
            }
        };
        tokio::join!(write, keep(stdout, &mut out, &size), keep(stderr, &mut err, &size));
        child.wait().await.ok()
    };
    let ended = tokio::time::timeout(Duration::from_millis(ms), work).await;
    let (code, late) = match ended {
        Ok(status) => (status.and_then(|s| s.code()), false),
        Err(_) => {
            kill_tree(pid);
            let _ = child.wait().await;
            (None, true)
        }
    };
    Ran {
        ok: code == Some(0),
        late,
        out: String::from_utf8_lossy(&out).into_owned(),
        err: String::from_utf8_lossy(&err).into_owned(),
        missing: false,
    }
}
/// Reads one of its outputs to the end, keeping what fits.
async fn keep(from: Option<impl AsyncRead + Unpin>, into: &mut Vec<u8>, size: &Cell<usize>) {
    let Some(mut from) = from else { return };
    let mut buf = vec![0u8; 16 << 10];
    loop {
        match from.read(&mut buf).await {
            Ok(0) | Err(_) => return,
            Ok(n) => {
                size.set(size.get() + n);
                if size.get() < MOST {
                    into.extend_from_slice(&buf[..n]);
                }
            }
        }
    }
}

/// Asks once whether the person has their own way of running ssh.
pub async fn ssh_is_own(root: &str) {
    if SSH_OWN.get().is_none() {
        let r =
            git(root, &["config", "--get", "core.sshCommand"], G { timeout: 5000, read: true, ..G::default() }).await;
        SSH_OWN.set(Some(!js::trim(&r.out).is_empty()));
    }
}
/// Reading: no optional locks, and this long at most.
pub fn rd(timeout: u64) -> G<'static> {
    G { read: true, timeout, ..G::default() }
}
/// Doing: this long at most.
pub fn dt(timeout: u64) -> G<'static> {
    G { timeout, ..G::default() }
}
/// Its lines, without empty ones (split(/\r?\n/).filter(Boolean)).
pub fn lines(s: &str) -> Vec<String> {
    s.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).filter(|l| !l.is_empty()).map(String::from).collect()
}
