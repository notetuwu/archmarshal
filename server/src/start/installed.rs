// How the installed program starts (the Node version had packaging/start.cjs for it): it finds its data folder, asks a copy that already
// runs on it to open its window and leaves it at that, or else goes on to start the server, with its output in
// logs/app.log in the data folder.
//   --no-window   start without opening the window (after an update: the open one reloads itself)
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// The folder the program is in.
fn home() -> Option<PathBuf> {
    std::env::current_exe().ok()?.parent().map(Path::to_path_buf)
}
/// The app folder with the built page beside the program (macOS: in the bundle's Resources), when it's the installed one.
pub fn app_folder() -> Option<PathBuf> {
    let home = home()?;
    [home.join("app"), home.join("..").join("Resources").join("app")]
        .into_iter()
        .find(|d| d.join("dist").join("index.html").is_file())
        .map(crate::base::files::resolve)
}

/// Next to the program when there's a "data" folder there (the portable copy), else the system's place for it.
pub fn data_folder(home: &Path) -> PathBuf {
    let portable = home.join("data");
    if portable.exists() {
        return portable;
    }
    let user = crate::base::files::home();
    if cfg!(windows) {
        let roaming = std::env::var_os("APPDATA").filter(|v| !v.is_empty()).map(PathBuf::from);
        return roaming.unwrap_or_else(|| user.join("AppData").join("Roaming")).join("Archmarshal");
    }
    if cfg!(target_os = "macos") {
        return user.join("Library").join("Application Support").join("Archmarshal");
    }
    let share = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()).map(PathBuf::from);
    share.unwrap_or_else(|| user.join(".local").join("share")).join("archmarshal")
}

/// The person started this one: the running copy may bring its window to the front in its stead.
fn may_come_forward(pid: u32) {
    #[cfg(windows)]
    // SAFETY: only gives away this program's own right.
    unsafe {
        let _ = windows::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(pid);
    }
    #[cfg(not(windows))]
    let _ = pid;
}

/// A copy already running on this data folder was asked to open its window: whether it did (None: none answered).
fn asked_running(data: &Path) -> Option<bool> {
    let Some(r) = std::fs::read(data.join("running.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
    else {
        return None;
    };
    let pid = r.get("pid").and_then(serde_json::Value::as_u64).unwrap_or(0) as u32;
    let port = r.get("port").and_then(serde_json::Value::as_u64).unwrap_or(0) as u16;
    if pid == 0 || pid == std::process::id() || port == 0 || !crate::base::proc::alive(pid) {
        return None;
    }
    may_come_forward(pid);
    window_opened(port).ok()
}
/// POST /api/desktop/window to that copy, within 5 seconds (before the runtime is there: a plain request).
pub(super) fn window_opened(port: u16) -> std::io::Result<bool> {
    let limit = Duration::from_secs(5);
    let mut s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), limit)?;
    s.set_read_timeout(Some(limit))?;
    s.set_write_timeout(Some(limit))?;
    let ask = format!(
        "POST /api/desktop/window HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    s.write_all(ask.as_bytes())?;
    let mut head = [0u8; 12];
    s.read_exact(&mut head)?;
    // ("HTTP/1.1 200")
    Ok(head[9] == b'2')
}

/// Sets the installed program up before the server starts; ends it when a running copy opened its window instead.
pub fn prepare(app: &Path) {
    let home = home().unwrap_or_default();
    let data = data_folder(&home);
    let _ = std::fs::create_dir_all(data.join("logs"));
    let no_window = std::env::args().any(|a| a == "--no-window");
    // Already running on this data: its window, and done.
    if asked_running(&data).is_some_and(|ok| ok || no_window) {
        std::process::exit(0);
    }
    // No console (the Windows program has none, and one started from a shortcut has nowhere to write): a log instead.
    super::console::log_to(&data.join("logs").join("app.log"));
    println!("\n---- {} Archmarshal starting from {}", crate::base::js::iso(crate::base::js::now()), home.display());
    // SAFETY: no other thread runs yet.
    unsafe {
        // (Not what a development copy started from the same shell would use.)
        for k in ["ARCHMARSHAL_LIVE", "APP_PORT", "API_PORT"] {
            std::env::remove_var(k);
        }
        std::env::set_var("PORTAL_DATA", &data);
        std::env::set_var("ARCHMARSHAL_PACKAGED", "1");
        std::env::set_var("ARCHMARSHAL_HOME", &home);
        // Its own port, not a PORT it inherited: started from a development copy's commands (or by an update's swap
        // script started from one) it came up on that copy's port, where its open window didn't look for it after an
        // update.
        let port = std::env::var("ARCHMARSHAL_PORT").ok().filter(|p| !p.is_empty()).unwrap_or_else(|| "5190".into());
        std::env::set_var("PORT", port);
        // (Not in the app folder: whatever this starts inherits its working directory, and a process whose directory
        // is a folder keeps that folder from being moved — an update's swap script moves the app folder once this one
        // has closed. The page is found through PORTAL_DIST instead; the server serves it from there.)
        std::env::set_var("PORTAL_DIST", app.join("dist"));
    }
    let _ = std::env::set_current_dir(&home);
}
