// What moving's parts share: the limits, what went wrong with a file in plain words, a path joined as Node joins one,
// and copying or moving a file or folder on the disk (links copied as links, never followed).
use crate::base::*;
use crate::code::workspace::common::{answer as plain_answer, bad};
use std::path::{Component, Path, PathBuf};

/// One dropped file is at most this big, one request carries at most this many; a copy is at most this much.
pub const MAX_FILE: usize = 25 * 1024 * 1024;
pub const MAX_FILES: usize = 500;
pub const MAX_COPY_ENTRIES: u64 = 20_000;
pub const MAX_COPY_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// How long something that was replaced is kept (the toast with Undo is long gone by then).
pub const HOLD_MS: u64 = 30 * 60 * 1000;
pub fn held_dir() -> PathBuf {
    std::env::temp_dir().join("archmarshal-held")
}

/// The answer to an error: one with a status as it is, any other in plain words.
pub fn answer(e: &Fail) -> Reply {
    let long = e.message.contains("name too long") || e.message.contains("filename or extension is too long");
    if e.status.is_none() && long {
        return plain_answer(&bad(400, "That name is too long."));
    }
    plain_answer(e)
}

/// path.join(a, b): "." and ".." worked out by the text alone (a dot or space at the end of a name stays).
pub fn join(a: &str, b: &str) -> String {
    let mut out = PathBuf::new();
    for c in Path::new(a).join(b).components() {
        match c {
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            Component::CurDir => {}
            c => out.push(c.as_os_str()),
        }
    }
    files::text(out)
}

/// How much there is under a path (links not followed); stops counting once it's too much.
pub fn measure(full: &Path) -> (u64, u64) {
    fn walk(p: &Path, n: &mut (u64, u64)) {
        let Ok(st) = std::fs::symlink_metadata(p) else { return };
        if n.0 > MAX_COPY_ENTRIES || n.1 > MAX_COPY_BYTES {
            return;
        }
        n.0 += 1;
        if st.is_dir() {
            // (One that can't be read: the copy says so.)
            for e in std::fs::read_dir(p).into_iter().flatten().flatten() {
                walk(&e.path(), n);
            }
        } else {
            n.1 += st.len();
        }
    }
    let mut n = (0, 0);
    walk(full, &mut n);
    n
}

/// fs.cp(from, to, {recursive, verbatimSymlinks}): never over something that's there.
pub fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    let st = std::fs::symlink_metadata(from)?;
    if st.file_type().is_symlink() {
        return link(&std::fs::read_link(from)?, from, to);
    }
    if st.is_dir() {
        std::fs::create_dir(to)?;
        for e in std::fs::read_dir(from)? {
            let e = e?;
            copy_tree(&e.path(), &to.join(e.file_name()))?;
        }
        return Ok(());
    }
    if std::fs::symlink_metadata(to).is_ok() {
        return Err(std::io::ErrorKind::AlreadyExists.into());
    }
    std::fs::copy(from, to).map(|_| ())
}
#[cfg(unix)]
fn link(target: &Path, _from: &Path, to: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, to)
}
#[cfg(windows)]
fn link(target: &Path, from: &Path, to: &Path) -> std::io::Result<()> {
    if std::fs::metadata(from).is_ok_and(|m| m.is_dir()) {
        std::os::windows::fs::symlink_dir(target, to)
    } else {
        std::os::windows::fs::symlink_file(target, to)
    }
}

/// fs.rmSync(p, {recursive, force}): whatever is there, gone (a link removed, not followed).
pub fn remove(p: &Path) -> std::io::Result<()> {
    match std::fs::symlink_metadata(p) {
        Err(_) => Ok(()),
        Ok(m) if m.is_dir() => std::fs::remove_dir_all(p),
        Ok(m) if m.file_type().is_symlink() && std::fs::remove_file(p).is_err() => std::fs::remove_dir(p),
        Ok(_) => std::fs::remove_file(p),
    }
}

/// A move that also works to another drive (copied there, then removed here).
pub fn move_to(from: &Path, to: &Path) -> Res {
    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices => {
            copy_tree(from, to)?;
            remove(from).or_else(|_| remove(from))?;
            Ok(())
        }
        Err(e) => Err(e.into()),
    }
}
