// Installing Strata itself, by running the command its README gives, hidden, keeping the last lines it prints.
use super::cli::strata_bin;
use super::program;
use super::state::CACHE;
use crate::base::proc;
use crate::base::*;
use serde::Serialize;
use std::cell::RefCell;

// ---- Installing Strata itself -------------------------------------------------------------------------------------------

/// The install command Strata's README gives for this system (its Terminal: no administrator rights, in your own folder).
pub const INSTALL_COMMAND: &str = if cfg!(windows) {
    "irm -TimeoutSec 120 https://github.com/Niko1221/Strata/releases/latest/download/install.ps1 | iex"
} else {
    "curl -fsSL --connect-timeout 15 --max-time 120 https://github.com/Niko1221/Strata/releases/latest/download/install.sh -o install.sh && sh install.sh"
};
#[derive(Clone, Debug, Default, Serialize)]
pub struct Install {
    pub phase: &'static str,
    pub log: Vec<String>,
    pub error: String,
    pub started: i64,
}
thread_local! {
    pub static INSTALL: RefCell<Install> = RefCell::new(Install { phase: "idle", ..Install::default() });
}
pub fn installing() -> bool {
    INSTALL.with_borrow(|i| i.phase == "running")
}

/// Runs Strata's own Windows install command in the background (hidden window), keeping the last lines it prints.
pub fn install_strata() {
    if installing() {
        return;
    }
    INSTALL.set(Install { phase: "running", log: vec![], error: String::new(), started: js::now() });
    let mut c = proc::cmd("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", INSTALL_COMMAND]);
    let keep: Rc<dyn Fn(&str)> = Rc::new(|chunk: &str| {
        INSTALL.with_borrow_mut(|i| {
            for line in chunk.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)) {
                if !js::trim(line).is_empty() {
                    i.log.push(js::cut(js::trim(line), 300).to_string());
                }
            }
            let over = i.log.len().saturating_sub(30);
            i.log.drain(..over);
        });
    });
    let running = match program::start(c, keep.clone(), keep) {
        Ok(r) => r,
        Err(e) => {
            INSTALL.with_borrow_mut(|i| (i.phase, i.error) = ("error", e.message));
            return;
        }
    };
    go(async move {
        let code = running.ended.await;
        if !installing() {
            return;
        }
        CACHE.with_borrow_mut(|c| *c = Default::default());
        let found = strata_bin().is_some();
        INSTALL.with_borrow_mut(|i| {
            if found {
                i.phase = "done";
                return;
            }
            i.phase = "error";
            let code = code.map_or("null".to_string(), |c| c.to_string());
            i.error = if code == "0" {
                "The installer finished, but Strata wasn't found. Try the installer from its releases page.".into()
            } else {
                i.log.last().cloned().unwrap_or_else(|| format!("The installer stopped (exit code {code})."))
            };
        });
    });
}
