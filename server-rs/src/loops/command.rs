// Running the project's own commands in the copy, hidden, and finding out what listens on this computer's ports.
use crate::base::{Signal, client, js, proc};
use std::collections::HashSet;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncReadExt;

pub struct Ran {
    pub ok: bool,
    pub out: String,
    pub late: bool,
}

/// Runs one of the project's own commands in the copy, hidden, for so long at most; what it wrote, the end of it.
/// `said` is told all it has written so far, as it comes.
pub async fn command(
    cmd: &str,
    cwd: &str,
    ms: u64,
    env: &[(&str, &str)],
    said: Option<&dyn Fn(&str)>,
    signal: Option<&Signal>,
) -> Ran {
    let strip = |s: &str| js::trim(&re!(r"\x1b\[[0-9;]*[A-Za-z]").replace_all(s, "")).to_string();
    if signal.is_some_and(Signal::aborted) {
        return Ran { ok: false, out: String::new(), late: false };
    }
    let mut c = proc::shell(cmd);
    c.current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    c.envs([("CI", "1"), ("FORCE_COLOR", "0"), ("NO_COLOR", "1")]).envs(env.iter().copied());
    let mut child = match proc::own_group(&mut c).spawn() {
        Ok(c) => c,
        Err(e) => return Ran { ok: false, out: strip(&e.to_string()), late: false },
    };
    let pid = child.id().unwrap_or(0);
    let (mut so, mut se) = (child.stdout.take(), child.stderr.take());
    let mut out = String::new();
    let (mut a, mut b) = ([0u8; 8192], [0u8; 8192]);
    let keep = |out: &mut String, bytes: &[u8]| {
        out.push_str(&String::from_utf8_lossy(bytes));
        if js::len(out) > 12_000 {
            *out = js::from(out, -12_000).to_string();
        }
        if let Some(f) = said {
            f(out);
        }
    };
    let late = tokio::time::sleep(Duration::from_millis(ms));
    tokio::pin!(late);
    let stop = async {
        match signal {
            Some(s) => s.wait().await,
            None => std::future::pending().await,
        }
    };
    tokio::pin!(stop);
    let (mut timed_out, mut exited) = (false, false);
    let ok = loop {
        if so.is_none() && se.is_none() {
            tokio::select! {
                s = child.wait() => { exited = true; break s.is_ok_and(|s| s.success()); }
                () = &mut late => { timed_out = true; break false; }
                () = &mut stop => break false,
            }
        }
        tokio::select! {
            n = async { so.as_mut().unwrap().read(&mut a).await }, if so.is_some() => match n {
                Ok(n) if n > 0 => keep(&mut out, &a[..n]),
                _ => so = None,
            },
            n = async { se.as_mut().unwrap().read(&mut b).await }, if se.is_some() => match n {
                Ok(n) if n > 0 => keep(&mut out, &b[..n]),
                _ => se = None,
            },
            () = &mut late => { timed_out = true; break false; }
            () = &mut stop => break false,
        }
    };
    // (What it started goes with it: a server the command ran would hold the copy's files.)
    if !exited && !child.try_wait().is_ok_and(|s| s.is_some()) {
        proc::kill_tree(pid);
    }
    Ran { ok, out: strip(&out), late: timed_out }
}

/// A port of this computer that's free now.
pub fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0").and_then(|s| s.local_addr()).map_or(0, |a| a.port())
}
/// Whether an address answers at all, within 3 seconds.
pub async fn answers(url: &str) -> bool {
    let req = client::http().get(url).timeout(Duration::from_secs(3));
    req.send().await.is_ok()
}
/// Addresses on this computer, as a command or a page names them.
pub fn local_urls(text: &str) -> Vec<String> {
    re!(r#"https?://(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}[^\s"'`<>)\]]*"#)
        .find_iter(text)
        .map(|m| m.as_str().to_string())
        .collect()
}

/// The ports of this computer that something listens on now; None when that can't be found out.
pub async fn listening() -> Option<HashSet<String>> {
    let cmd = if cfg!(windows) { "netstat -ano -p tcp" } else { "(ss -ltn || netstat -ltn) 2>/dev/null" };
    let here = std::env::current_dir().map(|d| d.to_string_lossy().into_owned()).unwrap_or_else(|_| ".".into());
    let res = command(cmd, &here, 15_000, &[], None, None).await;
    let found: HashSet<String> =
        re!(r"[:.](\d{2,5})\s+\S+\s+(?:LISTENING|\d+\s+LISTEN)|LISTEN\s+\d+\s+\d+\s+\S*:(\d{2,5})\s")
            .captures_iter(&res.out)
            .filter_map(|c| c.get(1).or_else(|| c.get(2)).map(|m| m.as_str().to_string()))
            .collect();
    (res.ok && !found.is_empty()).then_some(found)
}
