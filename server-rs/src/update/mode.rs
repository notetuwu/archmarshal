// How this copy can be updated (the installer, the portable copy, the app bundle, the Linux folder, or by hand), and
// the release file that fits it.
use super::kept::{home, packaged};
use crate::base::files;
use crate::shared::update::UpdateMode;
use std::path::{Path, PathBuf};

/// Whether this program may write in a folder (fs.accessSync W_OK).
pub fn writable(dir: &Path) -> bool {
    #[cfg(windows)]
    {
        // (Windows' read-only mark means nothing for a folder: Node asks only that it's there.)
        dir.exists()
    }
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        let Ok(c) = std::ffi::CString::new(dir.as_os_str().as_bytes()) else { return false };
        // SAFETY: a NUL-ended path of this call's own.
        unsafe { libc::access(c.as_ptr(), libc::W_OK) == 0 }
    }
}
/// The .app the running macOS app is in, or None.
pub fn mac_bundle() -> Option<PathBuf> {
    let home = files::text(home());
    let c = re!(r"^(.*\.app)/Contents/MacOS/?$").captures(&home)?;
    Some(PathBuf::from(c.get(1)?.as_str()))
}

pub fn update_mode() -> UpdateMode {
    let home = home();
    if !packaged() || home.as_os_str().is_empty() {
        return UpdateMode::Manual;
    }
    if cfg!(windows) {
        return if home.join("unins000.exe").exists() {
            UpdateMode::Installer
        } else if writable(&home) {
            UpdateMode::Portable
        } else {
            UpdateMode::Manual
        };
    }
    if cfg!(target_os = "macos") {
        // Started from where it was downloaded without moving it, macOS runs a read-only copy (App Translocation).
        return match mac_bundle() {
            Some(app)
                if !files::text(&app).contains("/AppTranslocation/")
                    && writable(app.parent().unwrap_or(Path::new(""))) =>
            {
                UpdateMode::Mac
            }
            _ => UpdateMode::Manual,
        };
    }
    if writable(&home) && writable(home.parent().unwrap_or(Path::new(""))) {
        UpdateMode::Linux
    } else {
        UpdateMode::Manual
    }
}

/// The end of the release file's name that fits this copy ("" for none).
pub fn suffix(mode: UpdateMode) -> String {
    let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    match mode {
        UpdateMode::Installer => "-windows-x64-setup.exe".into(),
        UpdateMode::Portable => "-windows-x64-portable.zip".into(),
        UpdateMode::Mac => format!("-macos-{arch}.zip"),
        UpdateMode::Linux => format!("-linux-{arch}.tar.gz"),
        UpdateMode::Manual => String::new(),
    }
}
