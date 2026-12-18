// Changing the tree: a new file or folder, renaming, deleting (to the Recycle Bin on Windows), showing it in the
// operating system's file manager.
use super::common::*;
use super::inside::{at_file, at_link};
use crate::base::*;
use std::path::Path;

fn said<'a>(b: &'a Value, k: &str) -> Option<&'a str> {
    b.get(k).and_then(Value::as_str)
}

/// A new, empty file (or folder), with the folders above it.
pub fn create(root: &str, b: &Value) -> Res<Value> {
    let f = at_file(root, said(b, "path"))?;
    if lstat(&f.full).is_some() {
        return Err(bad(409, "There's already something with that name."));
    }
    if b.get("dir").is_some_and(js::truthy) {
        std::fs::create_dir_all(&f.full)?;
    } else {
        std::fs::create_dir_all(dirname(&f.full))?;
        std::fs::OpenOptions::new().write(true).create_new(true).open(&f.full)?;
    }
    Ok(json!({ "ok": true, "path": f.rel }))
}

/// Renames or moves something within the folder.
pub fn rename(root: &str, b: &Value) -> Res<Value> {
    let (from, to) = (at_link(root, said(b, "from"))?, at_link(root, said(b, "to"))?);
    if lstat(&from.full).is_none() {
        return Err(bad(404, "That isn't there (anymore)."));
    }
    if from.full == to.full {
        return Ok(json!({ "ok": true, "path": to.rel }));
    }
    // (Only the capitals changed: on Windows the "other" name is the thing itself.)
    if lstat(&to.full).is_some() && !(WIN && fold(&from.full) == fold(&to.full)) {
        return Err(bad(409, "There's already something with that name."));
    }
    if fold(&from.full) != fold(&to.full) && within(&from.full, &to.full) {
        return Err(bad(400, "A folder can't be moved into itself."));
    }
    std::fs::create_dir_all(dirname(&to.full))?;
    std::fs::rename(&from.full, &to.full)?;
    Ok(json!({ "ok": true, "path": to.rel }))
}

/// Shows a file or folder in the operating system's file manager (Windows Explorer, macOS Finder, Linux's file
/// manager): the file is selected, or a folder itself is opened. Only what's inside the folder is asked for.
pub async fn reveal(root: &str, b: &Value) -> Res<Value> {
    let f = at_file(root, said(b, "path"))?;
    let Ok(st) = std::fs::metadata(&f.full) else { return Err(bad(404, "That isn't there (anymore).")) };
    super::bin::reveal(&f.full, st.is_dir());
    Ok(json!({ "ok": true, "path": f.rel }))
}

/// Removes a file or folder: to the Recycle Bin on Windows, for good elsewhere (and when the bin won't take it). A link
/// or junction is only itself removed, never what it points to.
pub async fn remove(root: &str, b: &Value) -> Res<Value> {
    let f = at_link(root, said(b, "path"))?;
    let Some(st) = lstat(&f.full) else { return Err(bad(404, "That isn't there (anymore).")) };
    if st.is_symlink() {
        if std::fs::remove_file(&f.full).is_err() {
            std::fs::remove_dir(&f.full)?;
        }
        return Ok(json!({ "ok": true, "recycled": false }));
    }
    if WIN && super::bin::recycle(&f.full).await {
        return Ok(json!({ "ok": true, "recycled": true }));
    }
    if let Some(st) = lstat(&f.full) {
        let full = f.full.clone();
        heavy(move || remove_all(Path::new(&full), st.is_dir())).await??;
    }
    Ok(json!({ "ok": true, "recycled": false }))
}
/// fs.rmSync(p, { recursive: true, force: true, maxRetries: 2 })
fn remove_all(p: &Path, dir: bool) -> std::io::Result<()> {
    let mut tries = 0;
    loop {
        let r = if dir { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) };
        match r {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) if tries < 2 && matches!(err::code(&e), "EBUSY" | "EACCES" | "ENOTEMPTY") => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(100 * tries));
            }
            r => return r,
        }
    }
}
