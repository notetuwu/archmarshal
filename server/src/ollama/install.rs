// Installing Ollama on Windows: its own install command, run hidden, keeping the last lines it prints.
use super::common::{INSTALL, INSTALL_COMMAND, Install};
use super::program::ollama_installed;
use super::system::keep;
use super::update::ensure_ollama;
use crate::base::*;
use std::process::Stdio;

/// Runs Ollama's own Windows install command in the background (hidden window), keeping the last lines it prints.
pub fn install_ollama() {
    if INSTALL.with_borrow(|i| i.phase == "running") {
        return;
    }
    INSTALL.set(Install { phase: "running", log: vec![], error: String::new(), started: js::now() });
    let mut c = proc::cmd("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND]);
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match c.spawn() {
        Ok(c) => c,
        Err(e) => {
            let e = Fail::from(e);
            INSTALL.with_borrow_mut(|i| (i.phase, i.error) = ("error", e.message));
            return;
        }
    };
    let (out, err) = (child.stdout.take(), child.stderr.take());
    go(async move {
        let line = |l: &str| {
            INSTALL.with_borrow_mut(|i| {
                i.log.push(js::cut(l, 300).to_string());
                let over = i.log.len().saturating_sub(30);
                i.log.drain(..over);
            })
        };
        tokio::join!(keep(out, &line, false), keep(err, &line, false));
        let code = child.wait().await.ok().and_then(|s| s.code());
        if !INSTALL.with_borrow(|i| i.phase == "running") {
            return;
        }
        if code == Some(0) && (ollama_installed() || ensure_ollama(true).await) {
            ensure_ollama(true).await;
            INSTALL.with_borrow_mut(|i| i.phase = "done");
            return;
        }
        let error = match code {
            Some(0) => "The installer finished, but Ollama wasn't found. Try the download from ollama.com.".to_string(),
            c => format!("The installer stopped (exit code {}).", c.map_or_else(|| "null".into(), |c| c.to_string())),
        };
        INSTALL.with_borrow_mut(|i| (i.phase, i.error) = ("error", error));
    });
}
