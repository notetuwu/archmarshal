// What formatting's parts share: the limits, and staying inside the folder a request names.
use crate::base::*;
use crate::code::editor::absolute;
use crate::code::editor::find::{is_dir, real};
use std::path::{Path, PathBuf};

pub fn dir() -> PathBuf {
    crate::store::data().join("prettier")
}
/// How long one file may take (the first in a while starts Prettier and its plugins too).
pub const LIMIT_MS: u64 = 15_000;
/// A Prettier left with nothing to do is ended after this long.
pub const IDLE_MS: u64 = 180_000;
/// Larger texts aren't formatted (the editor opens files up to 2 MB).
pub const MAX_TEXT: usize = 4 * 1024 * 1024;

/// The child is the parent or inside it (as path.relative tells: on Windows big and small letters are the same).
pub fn within(parent: &Path, child: &Path) -> bool {
    let low = |p: &Path| {
        let t = files::text(p);
        if cfg!(windows) { t.to_lowercase() } else { t }
    };
    let (a, b) = (low(parent), low(child));
    let a = a.trim_end_matches(std::path::MAIN_SEPARATOR);
    b == a || b.strip_prefix(a).is_some_and(|r| r.starts_with(std::path::MAIN_SEPARATOR))
}
pub fn root_of(raw: &Value) -> Res<PathBuf> {
    let raw = match raw {
        Value::String(s) if !s.trim().is_empty() && !s.contains('\0') && absolute(s) => s,
        _ => bail!(400; "Say which folder: its full path."),
    };
    let root = files::resolve(raw);
    if !is_dir(&root) {
        bail!(400; "That folder doesn't exist (anymore).");
    }
    Ok(root)
}
/// A file in the folder, on disk: refused when it leaves the folder (by "..", or through a link or junction).
pub fn file_in(root: &Path, raw: &Value) -> Res<PathBuf> {
    let out = || fail!(400; "That path is outside the folder.");
    let raw = match raw {
        Value::String(s) if !s.is_empty() && !s.contains('\0') => s,
        _ => bail!(400; "Say which file."),
    };
    if raw.split(['\\', '/']).any(|p| p == "..") {
        return Err(out());
    }
    let full = files::resolve(root.join(raw));
    if full == root || !within(root, &full) {
        return Err(out());
    }
    let Ok(real_root) = real(root) else { bail!(400; "That folder doesn't exist (anymore).") };
    let mut probe = full.clone();
    loop {
        let there = match std::fs::symlink_metadata(&probe).and_then(|_| real(&probe)) {
            Ok(t) => Some(t),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err(out()),
        };
        if let Some(t) = there {
            if !within(&real_root, &t) {
                return Err(out());
            }
            break;
        }
        match probe.parent() {
            Some(up) if within(root, up) => probe = up.to_path_buf(),
            _ => break,
        }
    }
    Ok(full)
}
