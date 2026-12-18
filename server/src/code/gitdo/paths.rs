// The folder a request is about, and its files checked to stay inside it (also through links and junctions).
use super::run::bad;
use crate::base::files::{resolve, text};
use crate::base::*;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub fn lstat(p: &Path) -> Option<fs::Metadata> {
    fs::symlink_metadata(p).ok()
}
/// A path's parts, to compare (Windows: whatever the case).
fn parts(p: &Path) -> Vec<String> {
    p.components()
        .filter(|c| !matches!(c, Component::CurDir))
        .map(|c| {
            let s = c.as_os_str().to_string_lossy();
            if cfg!(windows) { s.to_lowercase() } else { s.into_owned() }
        })
        .collect()
}
/// `child` is `parent` or inside it.
pub fn within(parent: &Path, child: &Path) -> bool {
    let (p, c) = (parts(parent), parts(child));
    c.len() >= p.len() && c[..p.len()] == p[..]
}
/// fs.realpathSync, without Windows' "\\?\" in front.
pub fn real(p: &Path) -> Option<PathBuf> {
    let r = text(fs::canonicalize(p).ok()?);
    Some(PathBuf::from(match (r.strip_prefix(r"\\?\UNC\"), r.strip_prefix(r"\\?\")) {
        (Some(u), _) => format!(r"\\{u}"),
        (_, Some(d)) => d.to_string(),
        _ => r,
    }))
}
fn absolute(raw: &str) -> bool {
    if cfg!(windows) {
        // (As Node has it: "\x", "/x" and "C:\x" are, "C:x" isn't.)
        let b = raw.as_bytes();
        matches!(b.first(), Some(b'\\' | b'/'))
            || (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'\\' | b'/'))
    } else {
        raw.starts_with('/')
    }
}

/// The folder a request is about: an absolute path to one that exists.
pub fn root_of(raw: &Value) -> Res<String> {
    let raw = match raw {
        Value::String(s) if !js::trim(s).is_empty() && !s.contains('\0') && absolute(s) => s,
        _ => return Err(bad(400, "Say which folder: its full path.")),
    };
    let root = resolve(raw);
    if !fs::metadata(&root).is_ok_and(|m| m.is_dir()) {
        return Err(bad(400, "That folder doesn't exist (anymore)."));
    }
    Ok(text(root))
}

/// A file in the folder: where it is on disk, and as the page names it (relative, forward slashes). Refused: "..", a
/// path that ends up outside, anything in .git, and a path that leaves the folder through a link or junction. The
/// last part may itself be a link or be gone, so it's the folder it lies in that must really be inside.
pub fn at(root: &str, raw: &Value) -> Res<(PathBuf, String)> {
    let out = || bad(400, "That path is outside the folder.");
    let raw = match raw {
        Value::String(s) if !s.is_empty() && !s.contains('\0') => s.as_str(),
        _ => return Err(bad(400, "Say which file.")),
    };
    if raw.split(['\\', '/']).any(|s| s == "..") {
        return Err(out());
    }
    let root_p = Path::new(root);
    let full = resolve(root_p.join(raw.trim_end_matches(['\\', '/'])));
    if !within(root_p, &full) {
        return Err(out());
    }
    let rel = full.components().skip(root_p.components().count()).map(|c| c.as_os_str().to_string_lossy());
    let rel = rel.collect::<Vec<_>>().join("/");
    if rel.is_empty() {
        return Err(bad(400, "Say which file in the folder."));
    }
    if rel.split('/').any(|s| s.eq_ignore_ascii_case(".git")) {
        return Err(bad(400, "That's git's own folder."));
    }
    let Some(real_root) = real(root_p) else { return Err(bad(400, "That folder doesn't exist (anymore).")) };
    let mut probe = full.parent().map_or_else(|| full.clone(), Path::to_path_buf);
    loop {
        if lstat(&probe).is_some() {
            // (A link to nowhere is outside.)
            let there = real(&probe).ok_or_else(out)?;
            if !within(&real_root, &there) {
                return Err(out());
            }
            break;
        }
        let up = probe.parent().map(Path::to_path_buf);
        match up {
            Some(up) if up != probe && within(root_p, &up) => probe = up,
            _ => break,
        }
    }
    Ok((full, rel))
}
