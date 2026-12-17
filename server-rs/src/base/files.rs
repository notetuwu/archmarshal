// Files: written whole (`server/files.ts`'s writeWhole), JSON read from one, and Node's path.resolve.
use super::{Res, err};
use serde::de::DeserializeOwned;
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

/// Writes a file so that it's either the old one or the new one, whole, whatever happens meanwhile (the program ends,
/// the power goes, the disk is full). Only the person may read it.
pub fn write_whole(file: &Path, text: &[u8]) -> Res {
    if let Some(d) = file.parent() {
        fs::create_dir_all(d)?;
    }
    let mut tmp = file.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    let put = || -> std::io::Result<()> {
        let mut f = private(&tmp)?;
        f.write_all(text)?;
        f.sync_all()?;
        drop(f);
        // (Windows refuses while a virus scanner or a backup has the old one open: tried again for a moment.)
        for i in 0.. {
            match fs::rename(&tmp, file) {
                Err(e) if i < 6 && matches!(err::code(&e), "EACCES" | "EBUSY") => {
                    std::thread::sleep(std::time::Duration::from_millis(10 * (i + 1)));
                }
                r => return r,
            }
        }
        Ok(())
    };
    put().inspect_err(|_| _ = fs::remove_file(&tmp)).map_err(Into::into)
}
/// A new file only the person may read (mode 600).
fn private(file: &Path) -> std::io::Result<fs::File> {
    let mut o = fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(file)
}
/// fs.writeFileSync(file, text, { mode: 0o600 }), its folder made when it isn't there.
pub fn write_private(file: &Path, text: &str) -> Res {
    if let Some(d) = file.parent() {
        fs::create_dir_all(d)?;
    }
    Ok(private(file)?.write_all(text.as_bytes())?)
}
/// What a JSON file holds; None when it isn't there or isn't that.
pub fn read_json<T: DeserializeOwned>(file: &Path) -> Option<T> {
    serde_json::from_slice(&fs::read(file).ok()?).ok()
}
/// path.resolve(p): absolute, without "." and "..", with the system's slashes. Asks the disk nothing.
pub fn resolve(p: impl AsRef<Path>) -> PathBuf {
    let p = std::path::absolute(p.as_ref()).unwrap_or_else(|_| p.as_ref().to_path_buf());
    let (mut root, mut names) = (OsString::new(), Vec::new());
    for c in p.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                names.pop();
            }
            Component::Normal(n) => names.push(n),
            c => root.push(c.as_os_str()),
        }
    }
    // (Put together as text: `push` would take a folder named "C:" in the middle for another disk, and start over there.)
    for (i, n) in names.iter().enumerate() {
        if i > 0 {
            root.push(std::path::MAIN_SEPARATOR_STR);
        }
        root.push(n);
    }
    root.into()
}
/// A path as text (as Node has it).
pub fn text(p: impl AsRef<Path>) -> String {
    p.as_ref().to_string_lossy().into_owned()
}
/// os.homedir()
pub fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[cfg(windows)]
    fn resolves_as_node_does() {
        for (from, to) in [
            (r"C:\a\..\b\.\c", r"C:\b\c"),
            (r"C:\p\C:\x\.env", r"C:\p\C:\x\.env"),
            (r"C:\..\..\a", r"C:\a"),
            (r"C:/a/b/", r"C:\a\b"),
            (r"\\srv\share\a\..\b", r"\\srv\share\b"),
            (r"C:\", r"C:\"),
        ] {
            assert_eq!(text(resolve(from)), to, "{from}");
        }
    }
}
