// The installed app's window: a Chromium browser in app mode with a profile of its own (set up so it behaves), else a
// tab of the default browser; and opening an address in the default browser.
use crate::base::{Res, Value, files, go};
use std::cell::Cell;
use std::path::PathBuf;
use std::process::Stdio;

thread_local! {
    /// The port the server listens on (set when it starts: until then there's no window to open).
    static PORT: Cell<u16> = const { Cell::new(0) };
}
pub fn set_window_port(at: u16) {
    PORT.set(at);
}
fn profile() -> PathBuf {
    crate::store::data().join("window")
}
fn prefs_file() -> PathBuf {
    profile().join("Default").join("Preferences")
}

fn browsers() -> Vec<PathBuf> {
    if cfg!(windows) {
        let bases: Vec<PathBuf> = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
            .iter()
            .filter_map(|k| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from))
            .collect();
        return [
            "Microsoft\\Edge\\Application\\msedge.exe",
            "Google\\Chrome\\Application\\chrome.exe",
            "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
            "Chromium\\Application\\chrome.exe",
        ]
        .iter()
        .flat_map(|exe| bases.iter().map(move |b| b.join(exe)))
        .collect();
    }
    if cfg!(target_os = "macos") {
        let home = std::env::var("HOME").unwrap_or_default();
        return ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"]
            .iter()
            .flat_map(|n| {
                [
                    PathBuf::from(format!("/Applications/{n}.app/Contents/MacOS/{n}")),
                    PathBuf::from(format!("{home}/Applications/{n}.app/Contents/MacOS/{n}")),
                ]
            })
            .collect();
    }
    ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"]
        .iter()
        .filter_map(|n| crate::base::proc::on_path(n, Some(&[""])))
        .collect()
}

/// Opens the window (again): our own (own/) where it can be shown, else a browser's.
pub fn open_window() {
    #[cfg(windows)]
    if PORT.get() != 0 && super::own::wanted() {
        return super::own::open(PORT.get(), profile(), browser_window);
    }
    browser_window();
}
/// One in app mode when there's a Chromium browser, else a tab of the default browser.
fn browser_window() {
    let port = PORT.get();
    if port == 0 {
        return;
    }
    let url = format!("http://127.0.0.1:{port}/");
    if let Some(browser) = browsers().into_iter().find(|p| p.exists()) {
        window_prefs();
        let mut c = tokio::process::Command::new(browser);
        c.arg(format!("--app={url}"))
            .arg(format!("--user-data-dir={}", files::text(profile())))
            .args(["--no-first-run", "--no-default-browser-check", "--window-size=1500,950"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(unix)]
        c.process_group(0);
        // (The child isn't waited for: it goes on by itself, and is reaped when it ends.)
        if c.spawn().is_err() {
            go(async move {
                let _ = open_in_browser(&url).await;
            });
        }
        return;
    }
    go(async move {
        if let Err(e) = open_in_browser(&url).await {
            eprintln!("The browser couldn't be opened: {}", e.message);
        }
    });
}

fn read_prefs() -> Option<Value> {
    serde_json::from_slice(&std::fs::read(prefs_file()).ok()?).ok()
}
/// What of Edge's own is switched off in the window, by its group and name in the profile: the mini menu over selected
/// text (copy and search, which popped up on every double-click), and Copilot's writing help (a blue dot beside the
/// text box, with a microphone and a pencil). Edge draws both over the page, so no style of ours reaches them.
const OFF: [(&str, &str); 2] = [("edge_quick_search", "show_mini_menu"), ("edge", "compose_inline_enabled")];

fn all_off(prefs: &Value) -> bool {
    OFF.iter().all(|(group, name)| prefs.get(group).and_then(|g| g.get(name)) == Some(&Value::Bool(false)))
}
/// Switches them off in a profile's settings, the others left as they are.
fn switch_off(prefs: &mut Value) {
    let Some(o) = prefs.as_object_mut() else { return };
    for (group, name) in OFF {
        let mut g = o.get(group).and_then(Value::as_object).cloned().unwrap_or_default();
        g.insert(name.into(), false.into());
        o.insert(group.into(), g.into());
    }
}
/// The window's own profile, set before it starts (OFF). An Edge that runs keeps its own copy and writes over this one.
fn window_prefs() {
    let file = prefs_file();
    // (One that's there but can't be read is left alone: written over, the profile's other settings would be lost.)
    let mut prefs = if file.exists() {
        match read_prefs() {
            Some(p) => p,
            None => return,
        }
    } else {
        Value::Object(Default::default())
    };
    if all_off(&prefs) {
        return;
    }
    switch_off(&mut prefs);
    if let Some(d) = file.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let _ = std::fs::write(&file, crate::base::js::json(&prefs));
}

/// Before the installer replaces the program, the window of that program closes (renew_window opens it again).
pub fn close_for_installer() {
    #[cfg(windows)]
    super::own::close_for_installer(PORT.get());
}
/// After an update the window that was open stays (it only loads the new page), so what's set when it starts never
/// reached it: when its profile lacks that, it's closed and opened again, once.
pub async fn renew_window() {
    if !cfg!(windows) {
        return;
    }
    #[cfg(windows)]
    if super::own::old_one_closed(PORT.get()).await {
        return open_window();
    }
    match read_prefs() {
        Some(p) if !all_off(&p) => {}
        _ => return,
    }
    match crate::browser_open::try_close_own_window(&files::text(profile())).await {
        Ok(s) if s == "closed" => {
            println!("The window is opened again, for settings it takes only when it starts.");
            open_window();
        }
        Ok(_) => {}
        Err(e) => eprintln!("The window couldn't be opened again: {}", e.message),
    }
}

/// Opens an address in the default browser; fails when it couldn't be.
pub async fn open_in_browser(url: &str) -> Res {
    if cfg!(windows) {
        crate::browser_open::open_on_windows(url, &files::text(profile())).await?;
        return Ok(());
    }
    let mut c = tokio::process::Command::new(if cfg!(target_os = "macos") { "open" } else { "xdg-open" });
    c.arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    c.process_group(0);
    c.spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switches_off_and_keeps_the_rest() {
        let mut p = serde_json::json!({ "edge": { "other": 1 }, "edge_quick_search": { "show_mini_menu": false } });
        assert!(!all_off(&p), "a profile from before the blue dot was switched off is set again");
        switch_off(&mut p);
        assert!(all_off(&p));
        assert_eq!(p["edge"]["other"], 1);
    }
}
