// Staying inside the folder a request names (as code/workspace does), and small file helpers.
use super::common::WIN;
use crate::base::*;
use crate::code::editor::absolute;
use crate::code::editor::find::{is_dir, real};
use std::path::{MAIN_SEPARATOR, Path, PathBuf};

pub fn fold(p: &str) -> String {
    if WIN { p.to_lowercase() } else { p.to_string() }
}
/// What follows `parent` in `child` (path.relative, for a child inside it), or None when it isn't inside.
pub fn relative(parent: &Path, child: &Path) -> Option<String> {
    let (a, b) = (files::text(parent), files::text(child));
    let a = a.trim_end_matches(MAIN_SEPARATOR);
    // (On Windows big and small letters are the same; lowercasing keeps the lengths of nearly all names.)
    let (fa, fb) = (fold(a), fold(&b));
    if fa.len() != a.len() || fb.len() != b.len() {
        return None;
    }
    if fb == fa {
        return Some(String::new());
    }
    let rest = fb.strip_prefix(&fa).filter(|r| r.starts_with(MAIN_SEPARATOR))?;
    Some(b[b.len() - rest.len() + 1..].to_string())
}
pub fn within(parent: &Path, child: &Path) -> bool {
    relative(parent, child).is_some()
}

/// The folder a request is about: an absolute path to one that exists.
pub fn root_of(raw: &Value) -> Res<String> {
    let raw = match raw {
        Value::String(s) if !s.trim().is_empty() && !s.contains('\0') && absolute(s) => s,
        _ => bail!(400; "Say which folder: its full path."),
    };
    let root = files::resolve(raw);
    if !is_dir(&root) {
        bail!(400; "That folder doesn't exist (anymore).");
    }
    Ok(files::text(root))
}

/// A file in the folder: where it is on disk, and as the page names it. Refused: "..", a path that ends up outside,
/// names Windows would read as something else, and a path that leaves the folder through a link or junction.
pub fn at(root: &str, raw: &Value) -> Res<(PathBuf, String)> {
    let out = || fail!(400; "That path is outside the folder.");
    let Some(raw) = raw.as_str().filter(|s| !s.contains('\0')) else { bail!(400; "Say which path.") };
    if raw.split(['\\', '/']).any(|s| s == "..") {
        return Err(out());
    }
    let root = Path::new(root);
    let full = files::resolve(root.join(if raw.is_empty() { "." } else { raw }));
    let Some(rel) = relative(root, &full) else { return Err(out()) };
    let rel = rel.replace(MAIN_SEPARATOR, "/");
    if rel.is_empty() {
        bail!(400; "Say which path in the folder.");
    }
    // (Asked of the names as sent: Windows' own resolving drops a dot or space at a name's end, which Node keeps.)
    // The rel's names are the last of those sent (a path sent whole starts with the folder's own).
    let names: Vec<&str> = raw.split(['\\', '/']).filter(|s| !s.is_empty() && *s != ".").collect();
    let names = &names[names.len().saturating_sub(rel.split('/').count())..];
    let bad = |s: &str| s.contains(['<', '>', ':', '"', '|', '?', '*']) || s.contains(|c: char| c < ' ');
    if WIN && names.iter().copied().chain(rel.split('/')).any(|s| bad(s) || s.ends_with(['.', ' '])) {
        bail!(400; "That name can't be used on this computer.");
    }
    // Through links: the deepest part that exists, as it really is, must be in the folder as it really is.
    let Ok(real_root) = real(root) else { bail!(400; "That folder doesn't exist (anymore).") };
    let mut probe = full.clone();
    loop {
        if std::fs::symlink_metadata(&probe).is_ok() {
            // (A link to nowhere doesn't get through.)
            let Ok(there) = real(&probe) else { return Err(out()) };
            if !within(&real_root, &there) {
                return Err(out());
            }
            break;
        }
        match probe.parent() {
            Some(up) if up != probe && within(root, up) => probe = up.to_path_buf(),
            _ => break,
        }
    }
    Ok((full, rel))
}
