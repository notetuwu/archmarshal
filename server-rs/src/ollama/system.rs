// What an update of Ollama reaches outside for (the tests put their own here): where it is, its version, its installer.
use super::common::INSTALL_COMMAND;
use super::program::ollama_launcher;
use crate::base::*;
use std::cell::RefCell;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

pub type OnLine = Rc<dyn Fn(&str)>;
/// Stand-ins a test puts here, for this thread.
#[derive(Clone, Default)]
pub struct System {
    pub launcher: Option<Rc<dyn Fn() -> Option<(String, Vec<String>)>>>,
    pub program_version: Option<Rc<dyn Fn() -> Soon<String>>>,
    pub install: Option<Rc<dyn Fn(OnLine) -> Soon<Res<i32>>>>,
}
thread_local! {
    pub static SYSTEM: RefCell<System> = RefCell::default();
}

/// How to start Ollama here, or None.
pub fn launcher() -> Option<(String, Vec<String>)> {
    match SYSTEM.with_borrow(|s| s.launcher.clone()) {
        Some(f) => f(),
        None => ollama_launcher(),
    }
}
/// The version of the program on the disk (it answers this also when its server doesn't run).
pub async fn program_version() -> String {
    if let Some(f) = SYSTEM.with_borrow(|s| s.program_version.clone()) {
        return f().await;
    }
    let Some((program, _)) = ollama_launcher() else { return String::new() };
    let exe = if program == "open" {
        "/Applications/Ollama.app/Contents/Resources/ollama".to_string()
    } else {
        re!(r"(?i)ollama app\.exe$").replace(&program, "ollama.exe").into_owned()
    };
    let Ok(ran) = proc::run(&exe, &["--version"], proc::Opts { timeout: 10_000, ..Default::default() }).await else {
        return String::new();
    };
    let said = format!("{}\n{}", ran.out(), ran.err());
    let m = re!(r"client version is (\d+\.\d+\.\d+)")
        .captures(&said)
        .or_else(|| re!(r"version is (\d+\.\d+\.\d+)").captures(&said));
    m.map(|c| c[1].to_string()).unwrap_or_default()
}

/// Runs the install command in a hidden window, telling each line it prints; its exit code.
pub async fn install(on_line: OnLine) -> Res<i32> {
    if let Some(f) = SYSTEM.with_borrow(|s| s.install.clone()) {
        return f(on_line).await;
    }
    let mut c = proc::cmd("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND]);
    // (PSModulePath from a newer PowerShell keeps Windows PowerShell from checking the installer's signature; the
    // other two would pin an old version or uninstall.)
    for (k, _) in std::env::vars_os() {
        if re!(r"(?i)^(PSModulePath|OLLAMA_VERSION|OLLAMA_UNINSTALL)$").is_match(&k.to_string_lossy()) {
            c.env_remove(k);
        }
    }
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let mut child = c.spawn()?;
    let (out, err) = (child.stdout.take(), child.stderr.take());
    let work = async {
        tokio::join!(keep(out, &*on_line, true), keep(err, &*on_line, true));
        child.wait().await
    };
    match tokio::time::timeout(std::time::Duration::from_secs(30 * 60), work).await {
        Ok(status) => Ok(status?.code().unwrap_or(-1)),
        Err(_) => bail!("The installer didn't finish in 30 minutes, so it was stopped."),
    }
}
/// Tells each line of what it prints (`plain`: but PowerShell's own records).
pub async fn keep(from: Option<impl AsyncRead + Unpin>, on_line: &dyn Fn(&str), plain: bool) {
    let Some(from) = from else { return };
    let mut lines = BufReader::new(from).split(b'\n');
    while let Ok(Some(b)) = lines.next_segment().await {
        let text = String::from_utf8_lossy(&b);
        for line in text.split('\r') {
            let line = js::trim(line);
            if !line.is_empty() && !(plain && re!(r"^(#< CLIXML|<Objs)").is_match(line)) {
                on_line(line);
            }
        }
    }
}
