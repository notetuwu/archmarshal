// Finding apps that run on this computer, and starting one that doesn't.
//
// Finding: every port something on this computer listens on is asked for an app manifest (shared/protocol/); what
// answers with one and isn't in the list yet is offered to be added.
//
// Starting: an app in the list can carry how it's started (a command, run in a folder; the app's manifest can suggest
// it, the person saves it). The portal runs that, hidden and on its own (no window, and it keeps running when the
// portal ends), when the person presses Start, and for apps marked so, when the portal itself starts.
use super::{Started, manifest_of};
use crate::base::*;
use crate::shared::protocol::{Manifest, clean_manifest};
use crate::shared::types::AppEntry;
use crate::store::read_settings;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::Duration;

pub(crate) fn port_of(url: &str) -> u16 {
    url::Url::parse(url).ok().and_then(|u| u.port_or_known_default()).unwrap_or(0)
}

// ---- Finding ----------------------------------------------------------------------------------------------------------

/// Where apps usually are, for a system whose listening ports can't be listed.
const USUAL: [u16; 7] = [3000, 4100, 5000, 5173, 8000, 8080, 47615];

/// The ports something on this computer listens on (netstat's list, which Windows, macOS and Linux all have).
async fn listening() -> Vec<u16> {
    let o = proc::Opts { timeout: 8000, most: 8 << 20, ..Default::default() };
    let ran = match proc::run("netstat", &["-an"], o).await {
        Ok(r) if r.ok() => r.out(),
        _ => return USUAL.to_vec(),
    };
    let mut found: Vec<u16> = vec![];
    for line in ran.split('\n') {
        if !re!(r"(?i)\bLISTEN").is_match(line) || !re!(r"(?i)^\s*tcp").is_match(line) {
            continue;
        }
        // The first address on the line is the local one: "127.0.0.1:5173", "[::]:5173", or on macOS "127.0.0.1.5173".
        let local = js::trim(line).split_whitespace().skip(1).find(|t| re!(r"[:.]\d{1,5}$").is_match(t));
        let p = local.and_then(|l| re!(r"(\d{1,5})$").captures(l)).and_then(|c| c[1].parse::<u32>().ok());
        if let Some(p) = p.filter(|p| (1024..65536).contains(p))
            && !found.contains(&(p as u16))
        {
            found.push(p as u16);
        }
    }
    if found.is_empty() { USUAL.to_vec() } else { found }
}

/// Apps running on this computer that aren't in the list: each with its address and what it says about itself.
pub async fn find_apps() -> Vec<(String, Rc<Manifest>)> {
    let entries = read_settings().apps.clone();
    let known: HashSet<u16> = entries.iter().map(|e| port_of(&e.url)).collect();
    let looked = futures_util::future::join_all(entries.iter().map(|e| manifest_of(&e.url, false))).await;
    let have: HashSet<String> = looked.into_iter().filter_map(|l| l.manifest.map(|m| m.id.clone())).collect();
    // (Not the portal itself, nor the ports it shows the apps' pages through: those would answer as the apps.)
    let (api, proxies) = (crate::share::api_port(), crate::proxy::proxy_ports());
    let mut ask: Vec<u16> =
        listening().await.into_iter().filter(|p| *p != api && !proxies.contains(p) && !known.contains(p)).collect();
    ask.sort_unstable();
    let found = futures_util::future::join_all(ask.into_iter().map(|p| async move {
        let url = format!("http://127.0.0.1:{p}");
        let work = async {
            let res = client::http().get(format!("{url}/api/portal/manifest")).send().await.ok()?;
            if !res.status().is_success() {
                return None;
            }
            let v: Value = res.json().await.ok()?;
            clean_manifest(&v)
        };
        let m = tokio::time::timeout(Duration::from_millis(1500), work).await.ok().flatten();
        m.map(|m| (url, Rc::new(m)))
    }))
    .await;
    // One app can answer on two ports (a second one for phones): the first is kept. One that's in the list already
    // under another address isn't offered again.
    let mut ids = HashSet::new();
    found.into_iter().flatten().filter(|(_, m)| !have.contains(&m.id) && ids.insert(m.id.clone())).collect()
}

// ---- Starting ---------------------------------------------------------------------------------------------------------

fn log_file(url: &str) -> PathBuf {
    crate::store::data().join("logs").join(format!("app-{}.log", port_of(url)))
}
fn log_tail(url: &str) -> String {
    let Ok(t) = std::fs::read_to_string(log_file(url)) else { return String::new() };
    let lines: Vec<&str> = re!(r"\r?\n").split(js::trim(&t)).collect();
    js::from(&lines[lines.len().saturating_sub(6)..].join("\n"), -800).to_string()
}

/// Runs an app's start command in its folder: hidden, on its own, with what it prints kept in data/logs.
fn launch(entry: &AppEntry) -> Res {
    let start = entry.start.clone().unwrap_or_default();
    let (cwd, command, log) = (start.cwd, start.command, log_file(&entry.url));
    if !cwd.is_empty() && !std::path::Path::new(&cwd).exists() {
        bail!("The folder {cwd} doesn't exist.");
    }
    if let Some(d) = log.parent() {
        std::fs::create_dir_all(d)?;
    }
    std::fs::write(&log, format!("{} {command}\n", js::iso(js::now())))?;
    // The app gets this computer's usual environment, not the portal's own settings (its PORT would move the app).
    let clean = |c: &mut tokio::process::Command| {
        for k in ["PORT", "APP_PORT", "API_PORT", "PORTAL_DATA"] {
            c.env_remove(k);
        }
    };
    #[cfg(windows)]
    {
        // Started through PowerShell with a hidden window, so neither the command nor anything it starts shows a
        // console, and it isn't ended together with the portal.
        let mut c = proc::cmd("powershell.exe");
        c.args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "Start-Process -FilePath $env:ComSpec -ArgumentList $env:PORTAL_APP_RUN -WorkingDirectory $env:PORTAL_APP_DIR -WindowStyle Hidden",
        ]);
        clean(&mut c);
        let dir = if cwd.is_empty() { files::text(std::env::current_dir().unwrap_or_default()) } else { cwd };
        c.env("PORTAL_APP_RUN", format!("/d /s /c \"{command} >> \"{}\" 2>&1\"", files::text(&log)));
        c.env("PORTAL_APP_DIR", dir);
        c.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        // (One that can't be started is said by the wait: it never answers.)
        if let Ok(mut child) = c.spawn() {
            go(async move { child.wait().await });
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let out = std::fs::OpenOptions::new().append(true).open(&log)?;
        let mut c = proc::shell(&command);
        clean(&mut c);
        if !cwd.is_empty() {
            c.current_dir(&cwd);
        }
        c.stdin(std::process::Stdio::null()).stdout(out.try_clone()?).stderr(out);
        proc::own_group(&mut c);
        if let Ok(mut child) = c.spawn() {
            go(async move { child.wait().await });
        }
        Ok(())
    }
}

thread_local! {
    static STARTING: RefCell<HashMap<String, task::Shared<Res<Started>>>> = RefCell::default();
}
/// Starts an app the way its entry says and waits until it answers (it may build itself first, so up to two minutes).
/// One that answers already is left alone.
pub async fn start_app(entry: &AppEntry) -> Res<Started> {
    if let Some(going) = STARTING.with_borrow(|s| s.get(&entry.url).cloned()) {
        return going.await;
    }
    let (e, url) = (entry.clone(), entry.url.clone());
    let work = task::shared(async move {
        let r = starting(&e).await;
        STARTING.with_borrow_mut(|s| s.remove(&e.url));
        r
    });
    STARTING.with_borrow_mut(|s| s.insert(url, work.clone()));
    work.await
}
async fn starting(entry: &AppEntry) -> Res<Started> {
    let now = manifest_of(&entry.url, true).await;
    if let Some(m) = now.manifest {
        return Ok(Started { ok: true, version: m.version.clone().unwrap_or_default(), started: false });
    }
    if entry.start.as_ref().is_none_or(|s| s.command.is_empty()) {
        bail!("How to start this app isn't set (Settings → Apps).");
    }
    launch(entry)?;
    // Asked often at first (an app that's built answers within half a second), then less: one that builds itself
    // first can take minutes.
    let t0 = js::now();
    while js::now() - t0 < 120_000 {
        sleep(if js::now() - t0 < 5000 { 100 } else { 500 }).await;
        if let Some(m) = manifest_of(&entry.url, true).await.manifest {
            return Ok(Started { ok: true, version: m.version.clone().unwrap_or_default(), started: true });
        }
    }
    let said = log_tail(&entry.url);
    let said = if said.is_empty() { String::new() } else { format!(" It said:\n{said}") };
    bail!("It was started, but nothing answers at {}.{said}", entry.url)
}

/// With the portal: the apps marked to start with it, if they aren't running.
pub fn start_apps_marked() {
    for e in read_settings().apps.iter() {
        if e.enabled && e.start.as_ref().is_some_and(|s| s.auto && !s.command.is_empty()) {
            let e = e.clone();
            go(async move {
                match start_app(&e).await {
                    Ok(r) if r.started => println!("Started the app at {}.", e.url),
                    Ok(_) => {}
                    Err(err) => println!(
                        "Couldn't start the app at {}: {}",
                        e.url,
                        err.message.split('\n').next().unwrap_or("")
                    ),
                }
            });
        }
    }
}
