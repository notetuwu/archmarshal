// What the folder's parts share: limits, the folders that are only fetched or built, answers that aren't 200, and
// small helpers for paths and file errors.
use crate::base::*;
use std::path::{Component, Path};

pub const WIN: bool = cfg!(windows);
/// A listing is cut here; a text file past MAX_TEXT isn't sent (`tooBig`).
pub const MAX_ENTRIES: usize = 2000;
pub const MAX_TEXT: u64 = 2 * 1024 * 1024;
pub const MAX_GIT_OUT: usize = 48_000_000;

/// Folders that hold what was fetched or built, not the project: shown dimmed, and what happens in them isn't told.
pub fn heavy_name(s: &str) -> bool {
    matches!(
        s,
        "node_modules"
            | ".git"
            | "dist"
            | "build"
            | ".next"
            | ".nuxt"
            | ".svelte-kit"
            | "target"
            | "__pycache__"
            | ".venv"
            | "venv"
            | ".cache"
            | ".turbo"
            | ".parcel-cache"
            | ".gradle"
            | ".pytest_cache"
            | ".mypy_cache"
            | ".tox"
            | "bower_components"
            | ".hg"
            | ".svn"
    )
}
/// The file a save is written to first (then renamed over the real one): never told about by the watcher.
pub fn temp(name: &str) -> bool {
    re!(r"\.am-[0-9a-f]{8}\.tmp$").is_match(name)
}

/// An answer that isn't 200: `status`, the words, and what else goes with them.
pub fn bad(status: u16, message: &str) -> Fail {
    Fail::new(message).status(status)
}

pub fn is_dir(p: impl AsRef<Path>) -> bool {
    std::fs::metadata(p).is_ok_and(|m| m.is_dir())
}
pub fn lstat(p: impl AsRef<Path>) -> Option<std::fs::Metadata> {
    std::fs::symlink_metadata(p).ok()
}
pub fn slashes(p: &str) -> String {
    if WIN { p.replace('\\', "/") } else { p.to_string() }
}
/// One spelling for a folder or a path, where the computer doesn't tell capitals apart.
pub fn fold(p: &str) -> String {
    if WIN { p.to_lowercase() } else { p.to_string() }
}
/// path.isAbsolute
pub fn is_absolute(p: &str) -> bool {
    if WIN { p.starts_with(['/', '\\']) || re!(r"^[a-zA-Z]:[\\/]").is_match(p) } else { p.starts_with('/') }
}
/// path.relative(parent, child) when `child` is `parent` or inside it ("" for the same), with forward slashes; None
/// when it's outside. Both are resolved paths.
pub fn relative(parent: &str, child: &str) -> Option<String> {
    let same =
        |a: &Component, b: &Component| fold(&a.as_os_str().to_string_lossy()) == fold(&b.as_os_str().to_string_lossy());
    let (p, c): (Vec<_>, Vec<_>) = (Path::new(parent).components().collect(), Path::new(child).components().collect());
    if c.len() < p.len() || !p.iter().zip(&c).all(|(a, b)| same(a, b)) {
        return None;
    }
    Some(c[p.len()..].iter().map(|x| x.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"))
}
pub fn within(parent: &str, child: &str) -> bool {
    relative(parent, child).is_some()
}
/// fs.realpathSync(p), as Node writes it (without Windows' `\\?\`).
pub fn realpath(p: &str) -> std::io::Result<String> {
    let r = files::text(std::fs::canonicalize(p)?);
    Ok(if let Some(unc) = r.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        r.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(r)
    })
}
/// path.resolve(p) as text.
pub fn resolve(p: impl AsRef<Path>) -> String {
    files::text(files::resolve(p))
}
/// path.dirname(p)
pub fn dirname(p: &str) -> String {
    Path::new(p).parent().map_or_else(|| p.to_string(), files::text)
}
/// stat.mtimeMs
pub fn mtime(m: &std::fs::Metadata) -> f64 {
    js::ms(m.modified())
}
/// A number as JSON, as JavaScript writes it.
pub fn number(n: f64) -> Value {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 9e15 { json!(n as i64) } else { json!(n) }
}

/// What went wrong with a file, in plain words.
pub fn plain(e: &Fail) -> (u16, String) {
    let (status, text) = match e.kind {
        "ENOENT" => (404, "That isn't there (anymore)."),
        "EPERM" | "EACCES" => (400, "That can't be done here (no permission, or another program has it open)."),
        "EBUSY" => (400, "Another program is using it."),
        "ENOTDIR" | "EEXIST" => (400, "Something else with that name is in the way."),
        "EISDIR" => (400, "That's a folder, not a file."),
        "ENOTEMPTY" => (400, "That folder isn't empty."),
        "ENOSPC" => (400, "The disk is full."),
        _ => return (500, e.message.clone()),
    };
    (status, text.to_string())
}
/// The answer to an error: a Bad one with its status and what goes with it, any other in plain words.
pub fn answer(e: &Fail) -> Reply {
    if let Some(status) = e.status {
        let mut body = Map::new();
        body.insert("error".into(), Value::String(e.message.clone()));
        if let Value::Object(more) = &e.data {
            body.extend(more.clone());
        }
        return reply::json(status, &body);
    }
    let (status, error) = plain(e);
    reply::json(status, &json!({ "error": error }))
}
