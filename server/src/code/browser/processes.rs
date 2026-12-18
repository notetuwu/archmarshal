// The browser's program and its processes: finding Edge or Chrome, ending a browser (never by name), its folders.
use super::state::{BROWSERS, Browser, says};
use crate::base::ws::Message;
use crate::base::{after, go, heavy, proc, sleep};
use std::path::{Path, PathBuf};
use std::rc::Rc;

/// Edge, or Chrome: where it is on this computer ("" when neither is).
pub fn find_browser() -> String {
    let mut at: Vec<PathBuf> = Vec::new();
    if let Some(b) = std::env::var_os("BROWSER_BIN").filter(|b| !b.is_empty()) {
        at.push(b.into());
    }
    if cfg!(windows) {
        let tops: Vec<PathBuf> = ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
            .iter()
            .filter_map(|v| std::env::var_os(v).filter(|t| !t.is_empty()).map(PathBuf::from))
            .collect();
        at.extend(tops.iter().map(|t| t.join("Microsoft").join("Edge").join("Application").join("msedge.exe")));
        at.extend(tops.iter().map(|t| t.join("Google").join("Chrome").join("Application").join("chrome.exe")));
    } else if cfg!(target_os = "macos") {
        at.push("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge".into());
        at.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome".into());
    } else {
        for f in ["microsoft-edge", "microsoft-edge-stable", "google-chrome", "google-chrome-stable", "chromium"] {
            at.push(format!("/usr/bin/{f}").into());
        }
        at.push("/usr/bin/chromium-browser".into());
    }
    at.into_iter().find(|f| f.is_file()).map(|f| f.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Ends a browser and its own processes, by its process id (never by name: other browsers run on this computer).
pub fn kill_tree(pid: u32) {
    if pid != 0 && proc::alive(pid) {
        proc::kill_tree(pid);
    }
}

/// The browsers (their main process, not its helpers) that run with one of these folders as their own: what started
/// them may have lost them (see start). Only on Windows, where that happens; slow (a second or two), so only when
/// something went wrong. The folders are this server's own, so these browsers are too.
pub async fn holders_of(dirs: &[PathBuf]) -> Vec<u32> {
    if !cfg!(windows) || dirs.is_empty() {
        return vec![];
    }
    let want: Vec<String> =
        dirs.iter().map(|d| crate::base::files::resolve(d).to_string_lossy().to_lowercase()).collect();
    let script = "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe' OR Name='chrome.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }";
    let o = proc::Opts { timeout: 15_000, most: 8 << 20, ..Default::default() };
    let ran = proc::run("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", script], o).await;
    let out = ran.map(|r| String::from_utf8_lossy(&r.out).into_owned()).unwrap_or_default();
    let mut pids = Vec::new();
    for line in out.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)) {
        let mut parts = line.split('\t');
        let pid = parts.next().unwrap_or("").trim().parse::<u32>().unwrap_or(0);
        let low = parts.next().unwrap_or("").to_lowercase();
        let has = |d: &String| {
            [format!("{d}\""), format!("{d} ")].iter().any(|at| {
                low.contains(&format!("--user-data-dir={at}")) || low.contains(&format!("--user-data-dir=\"{at}"))
            }) || low.ends_with(&format!("--user-data-dir={d}"))
        };
        if pid != 0 && want.iter().any(has) {
            pids.push(pid);
        }
    }
    pids
}

/// A browser's own folder (its profile), taken away once the browser has let go of it.
pub fn clear(dir: PathBuf) {
    go(async move {
        for tries in (0..=5).rev() {
            let d = dir.clone();
            let gone = heavy(move || remove(&d)).await.unwrap_or(false);
            if gone || tries == 0 {
                return;
            }
            sleep(1500).await;
        }
    });
}
/// fs.rm(dir, { recursive, force, maxRetries: 2 }): whether it's gone.
fn remove(dir: &Path) -> bool {
    for i in 0..3 {
        match std::fs::remove_dir_all(dir) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                if i < 2 {
                    std::thread::sleep(std::time::Duration::from_millis(100 * (i + 1)));
                }
            }
            _ => return true,
        }
    }
    false
}

/// Ends a browser: its calls are told it was closed, its process tree ended, its folder taken away (`sync`: at the
/// server's end, when there's no later for that).
pub fn end(b: &Rc<Browser>, sync: bool) {
    let asks = {
        let mut s = b.s.borrow_mut();
        if s.gone {
            return;
        }
        s.gone = true;
        if let Some(t) = s.idle.take() {
            t.stop();
        }
        s.on_load = None;
        std::mem::take(&mut s.asks)
    };
    BROWSERS.with_borrow_mut(|all| {
        if all.get(&b.chat_id).is_some_and(|x| Rc::ptr_eq(x, b)) {
            all.remove(&b.chat_id);
        }
    });
    for (_, a) in asks {
        let _ = a.send(Err(says("The browser was closed.")));
    }
    let _ = b.ws.send(Message::Close(None));
    kill_tree(b.pid);
    if !sync {
        let dir = b.dir.clone();
        after(800, move || clear(dir));
    }
}
