// Strata's command, `strata`, found and run hidden (its exit code and what it printed), and where it serves.
use crate::base::proc::{self, Opts};
use crate::base::*;
use crate::store::read_settings;
use std::path::PathBuf;
use tokio::process::Command;

pub fn strata_url() -> String {
    read_settings().ai.strata_url.clone()
}
/// The context a model is started with, in tokens: the one chosen in the settings (128k unless changed). Measured on
/// an RTX 4090 with Qwen4 Balanced and one request at a time: 128k costs about 90 of the model's 10,240 parts their
/// place on the card (they go to RAM) and about 3 GB more RAM than 32k, with no loss of speed on a short answer.
pub fn strata_context() -> i64 {
    read_settings().ai.strata_ctx
}
/// GET of one of its addresses as JSON, within `ms`; None when it doesn't answer, or not with JSON.
pub async fn ask(path: &str, ms: u64, only_ok: bool) -> Option<Value> {
    let url = format!("{}{path}", strata_url());
    let work = async {
        let r = client::http().get(&url).send().await.ok()?;
        if only_ok && !r.status().is_success() {
            return None;
        }
        r.json::<Value>().await.ok()
    };
    tokio::time::timeout(std::time::Duration::from_millis(ms), work).await.ok().flatten()
}
/// The context the model being served was started with (0: nothing is served, or the server doesn't say).
pub async fn served_context() -> i64 {
    let d = ask("/health", 800, false).await.unwrap_or(Value::Null);
    let n = js::number(d.get("max_context").unwrap_or(&Value::Null));
    if n.is_nan() { 0 } else { n as i64 }
}
/// Only a Strata at a local address is started or stopped from here: another address may be another machine.
pub fn local_port() -> u16 {
    let url = strata_url();
    re!(r"^http://(?:127\.0\.0\.1|localhost):(\d+)$")
        .captures(&url)
        .and_then(|c| c[1].parse::<f64>().ok())
        .map_or(0, |n| if n > 65535.0 { 0 } else { n as u16 })
}

// ---- The program ------------------------------------------------------------------------------------------------------

/// Strata's command where its installer puts it, or None if it isn't installed.
pub fn strata_bin() -> Option<PathBuf> {
    let places: Vec<PathBuf> = if cfg!(windows) {
        let env = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty());
        let root = env("STRATA_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env("LOCALAPPDATA").unwrap_or_default()).join("Strata"));
        vec![root.join("terminal").join("current").join("bin").join("strata.cmd")]
    } else {
        vec![
            files::home().join(".local").join("bin").join("strata"),
            "/usr/local/bin/strata".into(),
            "/opt/homebrew/bin/strata".into(),
        ]
    };
    places.into_iter().find(|p| p.is_file())
}

/// `strata` with these arguments, hidden. Every argument is a plain word checked by the caller (no spaces or quotes),
/// which is what lets the Windows command line be put together here: a .cmd can only be run through cmd.exe.
pub fn spawn_strata(args: &[String], more: &[(&str, &str)]) -> Res<Command> {
    let Some(bin) = strata_bin() else { bail!("Strata isn't installed.") };
    #[cfg(windows)]
    let mut c = {
        let mut c = proc::cmd(std::env::var_os("ComSpec").unwrap_or_else(|| "cmd.exe".into()));
        c.raw_arg(format!("/d /s /c \"\"{}\" {}\"", bin.display(), args.join(" ")));
        c
    };
    #[cfg(not(windows))]
    let mut c = {
        let mut c = proc::cmd(&bin);
        c.args(args);
        c
    };
    c.env("NO_COLOR", "1").env("PYTHONUTF8", "1");
    for (k, v) in more {
        c.env(k, v);
    }
    Ok(c)
}

/// What a run of `strata` gave: its exit code (-1: none), and what it printed.
#[derive(Clone, Debug, Default)]
pub struct Said {
    pub code: i32,
    pub out: String,
    pub err: String,
}
/// Runs `strata` to its end: its exit code and what it printed.
pub async fn strata(args: &[&str], ms: u64) -> Said {
    let args: Vec<String> = args.iter().map(|a| (*a).to_string()).collect();
    strata_owned(&args, ms).await
}
pub async fn strata_owned(args: &[String], ms: u64) -> Said {
    let c = match spawn_strata(args, &[]) {
        Ok(c) => c,
        Err(e) => return Said { code: -1, out: String::new(), err: e.message },
    };
    match proc::finish(c, Opts { timeout: ms, ..Opts::default() }).await {
        Ok(r) => {
            let (out, mut err) = (r.out(), r.err());
            if r.code.is_none() && err.is_empty() {
                err = "Strata took too long to answer.".into();
            }
            Said { code: r.code.unwrap_or(-1), out, err }
        }
        Err(e) => Said { code: -1, out: String::new(), err: e.message },
    }
}
/// The JSON object a `--output json` command prints (its last line that is one).
pub fn json_of(out: &str) -> Option<Value> {
    out.trim().lines().rev().find_map(|l| {
        let l = l.strip_suffix('\r').unwrap_or(l);
        serde_json::from_str::<Value>(l).ok().filter(|v| v.is_object() || v.is_array())
    })
}
pub fn same_name(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}
/// What a JSON value says as text: String(v ?? "") of the TypeScript, for a field of an object.
pub fn field(v: &Value, path: &[&str]) -> Value {
    let mut at = v;
    for k in path {
        match at.get(k) {
            Some(x) => at = x,
            None => return Value::Null,
        }
    }
    at.clone()
}
/// A number as JavaScript writes it in JSON (3, not 3.0; null for NaN).
pub fn js_num(x: f64) -> Value {
    if x.is_finite() && x.fract() == 0.0 && x.abs() < 9e15 { json!(x as i64) } else { json!(x) }
}
