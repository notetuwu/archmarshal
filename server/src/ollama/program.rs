// Ollama the program here: where it's installed, whether it answers, starting it hidden, and the graphics card.
use super::common::url;
use crate::base::task::{Shared, shared};
use crate::base::*;
use serde::Serialize;
use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// How to start Ollama here: the program and its arguments, or None if it isn't installed where Ollama puts itself.
pub fn ollama_launcher() -> Option<(String, Vec<String>)> {
    let exists = |p: &Path| p.is_file() || p.is_dir();
    let at = |p: PathBuf, args: &[&str]| Some((files::text(p), args.iter().map(|a| a.to_string()).collect()));
    let env = |k: &str| std::env::var(k).unwrap_or_default();
    if cfg!(windows) {
        for dir in [
            Path::new(&env("LOCALAPPDATA")).join("Programs").join("Ollama"),
            Path::new(&env("ProgramFiles")).join("Ollama"),
        ] {
            let dir = files::resolve(dir);
            // The bare server first: it has no window at all. The tray app can pop one open, so it's only the fallback.
            if exists(&dir.join("ollama.exe")) {
                return at(dir.join("ollama.exe"), &["serve"]);
            }
            if exists(&dir.join("ollama app.exe")) {
                return at(dir.join("ollama app.exe"), &[]);
            }
        }
        return None;
    }
    if cfg!(target_os = "macos") {
        for app in [PathBuf::from("/Applications/Ollama.app"), files::home().join("Applications").join("Ollama.app")] {
            if exists(&app) {
                return Some(("open".into(), vec!["-a".into(), files::text(app)]));
            }
        }
    }
    let dirs = [
        PathBuf::from("/usr/local/bin"),
        "/usr/bin".into(),
        "/opt/homebrew/bin".into(),
        files::home().join(".local/bin"),
    ];
    dirs.into_iter().map(|d| d.join("ollama")).find(|p| exists(p)).and_then(|p| at(p, &["serve"]))
}
pub fn ollama_installed() -> bool {
    super::system::launcher().is_some()
}
/// It answers.
pub async fn running() -> bool {
    let r = client::http().get(format!("{}/api/tags", url())).timeout(Duration::from_millis(800));
    r.send().await.is_ok_and(|r| r.status().is_success())
}

thread_local! {
    static STARTING: RefCell<Option<Shared<bool>>> = const { RefCell::new(None) };
    static LAST_TRY: Cell<i64> = const { Cell::new(0) };
}
/// Starts Ollama when it's installed and doesn't answer (by itself only when Settings says so, and at most every two
/// minutes); whether it answers then. Waits up to ~15 s.
pub async fn start_ollama(asked: bool) -> bool {
    let job = STARTING.with_borrow_mut(|s| {
        s.get_or_insert_with(|| {
            shared(async move {
                let up = start(asked).await;
                STARTING.set(None);
                up
            })
        })
        .clone()
    });
    job.await
}
async fn start(asked: bool) -> bool {
    if running().await {
        return true;
    }
    let settings = crate::store::read_settings();
    if !asked && !(settings.side.ai && settings.ai.auto_start.ollama) {
        return false;
    }
    // Only the default local address: another one may be another machine.
    let launcher =
        if re!(r"^http://(127\.0\.0\.1|localhost):11434$").is_match(&url()) { super::system::launcher() } else { None };
    let Some((program, args)) = launcher else { return false };
    if !asked && js::now() - LAST_TRY.get() < 120_000 {
        return false;
    }
    LAST_TRY.set(js::now());
    println!("Ollama is installed but not running; starting it.");
    let started = if cfg!(windows) && args.first().is_some_and(|a| a == "serve") {
        // Started by PowerShell with a hidden console, so the helpers Ollama starts don't each flash a console window.
        let mut c = proc::cmd("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"]);
        c.arg("Start-Process -FilePath $env:PORTAL_OLLAMA -ArgumentList 'serve' -WindowStyle Hidden");
        c.env("PORTAL_OLLAMA", &program);
        spawn_free(c)
    } else {
        let mut c = proc::cmd(&program);
        c.args(&args);
        spawn_free(c)
    };
    if !started {
        return false;
    }
    for _ in 0..30 {
        sleep(500).await;
        if running().await {
            return true;
        }
    }
    false
}
/// Starts a program that lives on by itself (it isn't waited for or ended with this one).
fn spawn_free(mut c: tokio::process::Command) -> bool {
    use std::process::Stdio;
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    c.process_group(0);
    match c.spawn() {
        Ok(mut child) => {
            go(async move { child.wait().await });
            true
        }
        Err(_) => false,
    }
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub mem_gb: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unified: Option<bool>,
}
/// The graphics card and its memory (NVIDIA via nvidia-smi), or a Mac's shared memory; None if unknown.
pub async fn gpu_info() -> Option<GpuInfo> {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        let gb = total_memory() as f64 / 1024f64.powi(3);
        return Some(GpuInfo { name: "Apple Silicon (shared memory)".into(), mem_gb: gb.round(), unified: Some(true) });
    }
    let args = ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"];
    let ran = proc::run("nvidia-smi", &args, proc::Opts { timeout: 4000, ..Default::default() }).await.ok()?;
    if !ran.ok() {
        return None;
    }
    let out = ran.out();
    let first = js::trim(&out).split('\n').next().unwrap_or("");
    let mut parts = first.split(',').map(js::trim);
    let (name, mib) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let mib = js::number(&Value::String(mib.into()));
    (!name.is_empty() && mib.is_finite() && mib != 0.0).then(|| GpuInfo {
        name: name.into(),
        mem_gb: (mib / 1024.0).round(),
        unified: None,
    })
}
/// os.totalmem() (only asked on a Mac).
fn total_memory() -> u64 {
    #[cfg(target_os = "macos")]
    {
        let mut size: u64 = 0;
        let mut len = std::mem::size_of::<u64>();
        let name = c"hw.memsize";
        // SAFETY: a plain system call that writes one u64 into `size`.
        unsafe { libc::sysctlbyname(name.as_ptr(), (&mut size as *mut u64).cast(), &mut len, std::ptr::null_mut(), 0) };
        return size;
    }
    #[allow(unreachable_code)]
    0
}
