// Updating Ollama: the same command that installs it downloads ollama.com's signed installer and runs it silently,
// which closes Ollama, puts the new version in place and starts it again. Models and settings are kept.
use super::common::{INSTALL_COMMAND, installing, ollama_json, remote};
use super::program::{running, start_ollama};
use super::pulls::pulling;
use super::system;
use crate::base::*;
use crate::program_update::{ProgramUpdate, Updatable, program_update};
use crate::shared::projects::RunState;
use crate::shared::update::compare_versions;
use std::cell::RefCell;
use std::time::Duration;

/// Makes sure Ollama answers: starts it if it's installed but not running (at most every 2 minutes). Waits up to
/// ~15 s. By itself it is only started when Settings says so; `asked` is the person asking for it (Start, a download).
pub async fn ensure_ollama(asked: bool) -> bool {
    // (While it's being updated nothing starts it: its files are being replaced.)
    if ollama_updating() {
        let _ = ollama_update().settled(None).await;
    }
    start_ollama(asked).await
}
/// An update of it is under way.
pub fn ollama_updating() -> bool {
    ollama_update().running()
}
/// Until no update is under way.
pub async fn ollama_settled(signal: Option<&Signal>) -> Res {
    ollama_update().settled(signal).await
}

thread_local! {
    static LATEST_URL: RefCell<String> = RefCell::new("https://api.github.com/repos/ollama/ollama/releases/latest".into());
    static UPDATE: ProgramUpdate = made();
}
/// For tests: where the latest release is asked.
#[cfg(test)]
pub fn latest_at(url: &str) {
    LATEST_URL.set(url.into());
}
async fn latest_ollama() -> Res<String> {
    let url = LATEST_URL.with_borrow(Clone::clone);
    let r = client::http()
        .get(url)
        .header("User-Agent", "local-model-manager")
        .header("Accept", "application/vnd.github+json");
    let res = r.timeout(Duration::from_secs(12)).send().await.map_err(crate::ai::fetch_err)?;
    if !res.status().is_success() {
        bail!("GitHub: HTTP {}", res.status().as_u16());
    }
    let j: Value = res.json().await.map_err(crate::ai::fetch_err)?;
    let tag = j.get("tag_name").filter(|t| js::truthy(t)).map(js::text).unwrap_or_default();
    let v = tag.strip_prefix('v').unwrap_or(&tag).to_string();
    if !re!(r"^\d+\.\d+\.\d+$").is_match(&v) {
        bail!("GitHub didn't say which version is the latest.");
    }
    Ok(v)
}
async fn installed_ollama() -> String {
    let said = if running().await {
        ollama_json("/api/version", 4000)
            .await
            .ok()
            .and_then(|j| j.get("version").filter(|v| js::truthy(v)).map(js::text))
    } else {
        None
    };
    match said.filter(|s| !s.is_empty()) {
        Some(v) => v,
        None => system::program_version().await,
    }
}
/// A download of Ollama's that this server didn't start (its app, `ollama pull` in a terminal): a partial file of a
/// model written in the last two minutes.
fn downloading_elsewhere() -> bool {
    let dir = std::env::var_os("OLLAMA_MODELS")
        .filter(|d| !d.is_empty())
        .map_or_else(|| files::home().join(".ollama").join("models"), Into::into)
        .join("blobs");
    let Ok(list) = std::fs::read_dir(dir) else { return false };
    list.flatten().any(|e| {
        e.file_name().to_string_lossy().contains("-partial")
            && js::now() as f64 - js::ms(e.metadata().and_then(|m| m.modified())) < 120_000.0
    })
}
async fn blocked() -> String {
    if installing() {
        return "Ollama is being installed.".into();
    }
    if let Some(name) = pulling() {
        return format!("{name} is downloading. Update when it's done, or cancel it.");
    }
    if downloading_elsewhere() {
        return "Ollama is downloading a model. Update when it's done.".into();
    }
    let busy = crate::runs::run_states().iter().any(|r| {
        matches!(r.state, RunState::Working | RunState::Waiting)
            && r.model.as_deref().is_none_or(|m| m.is_empty() || m.starts_with("ollama::"))
    });
    if busy { "A chat is working. Update when it's done, or stop it.".into() } else { String::new() }
}
async fn update(tell: Rc<dyn Fn(&str)>) -> Res {
    let before = installed_ollama().await;
    let ran = running().await;
    let want = latest_ollama().await.unwrap_or_default();
    let log = Rc::new(RefCell::new(Vec::<String>::new()));
    tell("Downloading the installer…");
    let (l, t) = (log.clone(), tell.clone());
    let code = system::install(Rc::new(move |line: &str| {
        let mut log = l.borrow_mut();
        log.push(js::cut(line, 300).to_string());
        let over = log.len().saturating_sub(30);
        log.drain(..over);
        drop(log);
        match re!(r"(\d{1,3}(?:\.\d+)?)\s?%").captures(line) {
            Some(c) => {
                t(&format!("Downloading the installer… {}%", js::num(c[1].parse::<f64>().unwrap_or(0.0).min(100.0))))
            }
            None => t(line),
        }
    }))
    .await?;
    let last = |n: usize| {
        let log = log.borrow();
        log[log.len().saturating_sub(n)..].join(" ")
    };
    if code != 0 {
        let said = last(3);
        bail!("{}", if said.is_empty() { format!("The installer stopped (exit code {code}).") } else { said });
    }
    let after = system::program_version().await;
    if after.is_empty() || (after == before && !want.is_empty() && compare_versions(&want, &after) > 0.0) {
        let now = if after.is_empty() { "not found" } else { &after };
        bail!("{}", js::trim(&format!("The installer finished, but Ollama is still {now}. {}", last(2))));
    }
    // (The installer starts Ollama itself; one that ran before and hasn't come back in a while is started.)
    if ran {
        tell("Starting Ollama…");
        for _ in 0..20 {
            if running().await {
                break;
            }
            sleep(500).await;
        }
        if !running().await && !start_ollama(true).await {
            bail!("Ollama was updated to {after}, but didn't start again. Start it above.");
        }
    }
    Ok(())
}
fn made() -> ProgramUpdate {
    let u = program_update(Updatable {
        key: "ollama",
        managed: Rc::new(|| !remote() && system::launcher().is_some()),
        can_run: cfg!(windows),
        command: INSTALL_COMMAND.into(),
        installed: Rc::new(|| Box::pin(async { Ok(installed_ollama().await) })),
        check: Rc::new(|| {
            Box::pin(async {
                let (installed, latest) = futures_util::join!(installed_ollama(), latest_ollama());
                let latest = latest?;
                if installed.is_empty() {
                    bail!("Ollama didn't say which version it is.");
                }
                let newer = compare_versions(&latest, &installed) > 0.0;
                Ok(json!({ "installed": installed, "latest": latest, "newer": newer }))
            })
        }),
        run: Rc::new(|tell| Box::pin(update(tell))),
    });
    u.blocked_by(Rc::new(|| Box::pin(blocked())));
    u
}
pub fn ollama_update() -> ProgramUpdate {
    UPDATE.with(Clone::clone)
}
