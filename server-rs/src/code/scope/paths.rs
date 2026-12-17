// Paths as Node's path.resolve and path.relative read them (case-insensitive on Windows), and, for what's kept from
// the model, as Windows itself opens them: "\\?\C:\x", "x.key.", "x.key ", "x.key:stream" are all the file x.key.
use crate::base::files;
use std::path::{Component, Path};

const WIN: bool = cfg!(windows);

/// path.resolve(base, file). On Windows "C:x" (a drive without its root) is taken in `base` when that's on the drive.
pub fn resolve_in(base: &str, file: &str) -> String {
    let mut file = file.to_string();
    if WIN {
        let b = file.as_bytes();
        let bare_drive =
            b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && !matches!(b.get(2), Some(b'/' | b'\\'));
        if bare_drive {
            let rest = file[2..].to_string();
            let same = base.len() >= 2 && base[..2].eq_ignore_ascii_case(&file[..2]);
            file = if same { format!("{base}\\{rest}") } else { format!("{}\\{rest}", &file[..2]) };
        }
    }
    files::text(files::resolve(Path::new(base).join(&file)))
}

/// The same file, written as Windows' own APIs would take it: the "\\?\" and "\\.\" device forms written plainly.
pub fn plain(p: &str) -> String {
    if !WIN {
        return p.to_string();
    }
    let s = p.replace('/', "\\");
    for unc in [r"\\?\UNC\", r"\\.\UNC\"] {
        if s.len() >= unc.len() && s[..unc.len()].eq_ignore_ascii_case(unc) {
            return format!(r"\\{}", &s[unc.len()..]);
        }
    }
    for dev in [r"\\?\", r"\\.\"] {
        if let Some(rest) = s.strip_prefix(dev) {
            return rest.to_string();
        }
    }
    s
}

/// A resolved path as its start (drive or share) and its names. `opened`: each name as Windows opens it (without a
/// stream after ":", without trailing dots and spaces).
pub fn parts(p: &str, opened: bool) -> (String, Vec<String>) {
    let (mut start, mut names) = (String::new(), vec![]);
    for c in Path::new(p).components() {
        match c {
            Component::Prefix(x) => start = x.as_os_str().to_string_lossy().into_owned(),
            Component::RootDir | Component::CurDir => {}
            Component::ParentDir => {
                names.pop();
            }
            Component::Normal(n) => {
                let n = n.to_string_lossy();
                names.push(if opened && WIN { as_opened(&n) } else { n.into_owned() });
            }
        }
    }
    (start, names)
}
fn as_opened(name: &str) -> String {
    let base = name.split(':').next().unwrap_or(name);
    let trimmed = base.trim_end_matches(['.', ' ']);
    if trimmed.is_empty() { base.to_string() } else { trimmed.to_string() }
}

fn same(a: &str, b: &str) -> bool {
    if WIN { a.eq_ignore_ascii_case(b) || a.to_lowercase() == b.to_lowercase() } else { a == b }
}

/// path.relative(root, full) when `full` is inside `root`, forward slashes; None when it's the root itself or outside.
pub fn inside(root: &str, full: &str, opened: bool) -> Option<String> {
    let (rs, rn) = parts(root, opened);
    let (fs, fnames) = parts(full, opened);
    if !same(&rs, &fs) || fnames.len() <= rn.len() || !rn.iter().zip(&fnames).all(|(a, b)| same(a, b)) {
        return None;
    }
    // (path.relative's ".." test reads a name that starts with ".." as outside: kept for what's shown, not for what's
    // kept from the model, where "..env" inside the folder is inside.)
    let rel = fnames[rn.len()..].join("/");
    (opened || !rel.starts_with("..")).then_some(rel)
}
