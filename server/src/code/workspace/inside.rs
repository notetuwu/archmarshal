// Staying inside the folder: the folder a request names, and a path in it checked (links and junctions included).
use super::common::*;
use crate::base::*;
use std::path::Path;

/// The folder a request is about: an absolute path to one that exists.
pub fn root_of(raw: Option<&str>) -> Res<String> {
    let Some(raw) = raw.filter(|r| !r.trim().is_empty() && !r.contains('\0') && is_absolute(r)) else {
        return Err(bad(400, "Say which folder: its full path."));
    };
    let root = resolve(raw);
    if !is_dir(&root) {
        return Err(bad(400, "That folder doesn't exist (anymore)."));
    }
    Ok(root)
}
/// The same, from a JSON field.
pub fn root_in(v: &Value) -> Res<String> {
    root_of(v.get("root").and_then(Value::as_str))
}

/// A path in the folder: where it is on disk, and as the page names it.
pub struct At {
    pub full: String,
    /// Relative, forward slashes; "" is the folder itself.
    pub rel: String,
}
#[derive(Clone, Copy, Default)]
pub struct Opts {
    /// The folder itself may be named.
    pub top: bool,
    /// The last part may itself be a link (it's about to be renamed or removed, not followed).
    pub link: bool,
}
const TOP: Opts = Opts { top: true, link: false };
const LINK: Opts = Opts { top: false, link: true };
pub fn at_top(root: &str, raw: Option<&str>) -> Res<At> {
    at(root, raw, TOP)
}
pub fn at_link(root: &str, raw: Option<&str>) -> Res<At> {
    at(root, raw, LINK)
}
pub fn at_file(root: &str, raw: Option<&str>) -> Res<At> {
    at(root, raw, Opts::default())
}

/// Refused: "..", a path that ends up outside, names Windows would read as something else, and a path that leaves the
/// folder through a link or junction.
pub fn at(root: &str, raw: Option<&str>, opts: Opts) -> Res<At> {
    let out = || bad(400, "That path is outside the folder.");
    let Some(raw) = raw.filter(|r| !r.contains('\0')) else { return Err(bad(400, "Say which path.")) };
    let names: Vec<&str> = raw.split(['\\', '/']).collect();
    if names.contains(&"..") {
        return Err(out());
    }
    let full = resolve(Path::new(root).join(if raw.is_empty() { "." } else { raw }));
    let Some(rel) = relative(root, &full) else { return Err(out()) };
    if rel.is_empty() && !opts.top {
        return Err(bad(400, "Say which path in the folder."));
    }
    let wrong = |s: &str| re!(r"[<>:|?*\x00-\x1f]").is_match(s) || s.contains('"') || s.ends_with(['.', ' ']);
    // (Windows drops a dot or space at the end of a name when the path is resolved: the names as they were sent say.
    // Of an absolute path, only those inside the folder.)
    let sent: Vec<&str> = names.iter().copied().filter(|s| !s.is_empty() && *s != ".").collect();
    let sent = if is_absolute(raw) { &sent[sent.len().saturating_sub(rel.split('/').count())..] } else { &sent[..] };
    if WIN && (rel.split('/').any(wrong) || (!rel.is_empty() && sent.iter().any(|s| s.ends_with(['.', ' '])))) {
        return Err(bad(400, "That name can't be used on this computer."));
    }
    // Through links: the deepest part that exists, as it really is, must be in the folder as it really is.
    let real = realpath(root).map_err(|_| bad(400, "That folder doesn't exist (anymore)."))?;
    let mut probe = if opts.link && !rel.is_empty() { dirname(&full) } else { full.clone() };
    loop {
        if lstat(&probe).is_some() {
            // (A link to nowhere.)
            let there = realpath(&probe).map_err(|_| out())?;
            if !within(&real, &there) {
                return Err(out());
            }
            break;
        }
        let up = dirname(&probe);
        if up == probe || !within(root, &up) {
            break;
        }
        probe = up;
    }
    Ok(At { full, rel })
}
