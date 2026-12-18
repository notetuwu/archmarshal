// Other programs: started without a window, run to their end with a limit on time and output, ended with all they started.
pub use super::kill::{alive, kill_tree};
use super::{Res, Signal};
use std::ffi::OsStr;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;

pub const WIN: bool = cfg!(windows);

/// A command that opens no window. Its input, output and errors are the caller's to set.
pub fn cmd(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c
}
/// A line for the system's shell (`spawn(line, { shell: true })`).
pub fn shell(line: &str) -> Command {
    #[cfg(windows)]
    {
        let mut c = cmd(std::env::var_os("ComSpec").unwrap_or_else(|| "cmd.exe".into()));
        c.raw_arg(format!("/d /s /c \"{line}\""));
        c
    }
    #[cfg(not(windows))]
    {
        let mut c = cmd("/bin/sh");
        c.arg("-c").arg(line);
        c
    }
}
/// In a group of its own, so `kill_tree` ends all it starts (on Windows the tree is found by parents instead).
pub fn own_group(c: &mut Command) -> &mut Command {
    #[cfg(unix)]
    c.process_group(0);
    c
}

#[derive(Default)]
pub struct Opts {
    pub cwd: Option<PathBuf>,
    /// Added to the environment.
    pub env: Vec<(String, String)>,
    /// In milliseconds; 0: no limit.
    pub timeout: u64,
    /// The most of its output that's kept, in bytes; more ends it (0: 64 MB).
    pub most: usize,
    pub input: Option<Vec<u8>>,
    pub signal: Option<Signal>,
}
#[derive(Debug, Default)]
pub struct Ran {
    /// None: it was ended (its time was up, it wrote too much, or it was stopped).
    pub code: Option<i32>,
    pub out: Vec<u8>,
    pub err: Vec<u8>,
}
impl Ran {
    pub fn ok(&self) -> bool {
        self.code == Some(0)
    }
    pub fn out(&self) -> String {
        String::from_utf8_lossy(&self.out).into_owned()
    }
    pub fn err(&self) -> String {
        String::from_utf8_lossy(&self.err).into_owned()
    }
}
/// Runs a program to its end. An error only when it can't be started.
pub async fn run<S: AsRef<OsStr>>(program: impl AsRef<OsStr>, args: &[S], o: Opts) -> Res<Ran> {
    let mut c = cmd(program);
    c.args(args);
    finish(c, o).await
}
/// The same for a command made already.
pub async fn finish(mut c: Command, o: Opts) -> Res<Ran> {
    if let Some(d) = &o.cwd {
        c.current_dir(d);
    }
    c.envs(o.env.iter().map(|(k, v)| (k, v)));
    c.stdin(if o.input.is_some() { Stdio::piped() } else { Stdio::null() });
    c.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = own_group(&mut c).spawn()?;
    let pid = child.id().unwrap_or(0);
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let most = if o.most == 0 { 64 << 20 } else { o.most };
    let mut ran = Ran::default();
    let input = async {
        if let (Some(mut i), Some(b)) = (stdin, &o.input) {
            let _ = i.write_all(b).await;
        }
    };
    let ended = {
        let work = async {
            let (_, a, b) = tokio::join!(input, read(stdout, &mut ran.out, most), read(stderr, &mut ran.err, most));
            if a && b { child.wait().await.ok() } else { None }
        };
        let late = async {
            match o.timeout {
                0 => std::future::pending().await,
                ms => tokio::time::sleep(Duration::from_millis(ms)).await,
            }
        };
        let stopped = async {
            match &o.signal {
                Some(s) => s.wait().await,
                None => std::future::pending().await,
            }
        };
        tokio::select! { e = work => e, () = late => None, () = stopped => None }
    };
    match ended {
        Some(status) => ran.code = status.code(),
        None => {
            kill_tree(pid);
            let _ = child.wait().await;
        }
    }
    Ok(ran)
}
/// False: there was more than is kept.
async fn read(from: Option<impl AsyncRead + Unpin>, into: &mut Vec<u8>, most: usize) -> bool {
    let Some(mut from) = from else { return true };
    let mut buf = vec![0u8; 16 << 10];
    loop {
        match from.read(&mut buf).await {
            Ok(0) | Err(_) => return true,
            Ok(n) if into.len() + n > most => return false,
            Ok(n) => into.extend_from_slice(&buf[..n]),
        }
    }
}
/// Where a program is on the PATH (Windows: with one of PATHEXT's endings, or `exts`).
pub fn on_path(name: &str, exts: Option<&[&str]>) -> Option<PathBuf> {
    let own = std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".into()).to_lowercase();
    let exts: Vec<&str> = match exts {
        Some(e) => e.to_vec(),
        None if WIN => own.split(';').collect(),
        None => vec![""],
    };
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).find_map(|d| exts.iter().map(|e| d.join(format!("{name}{e}"))).find(|f| f.is_file()))
}
