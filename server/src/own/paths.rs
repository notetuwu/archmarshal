// Node's path functions as the tools use them on the text a model sent: isAbsolute, basename, dirname, join, and
// resolve to text. (Rust's own `is_absolute` says no to "\x" on Windows, which Node calls absolute.)
use crate::base::files;
use std::path::Path;

pub const WIN: bool = cfg!(windows);

/// path.isAbsolute(p)
pub fn is_absolute(p: &str) -> bool {
    if WIN { p.starts_with(['/', '\\']) || re!(r"^[a-zA-Z]:[\\/]").is_match(p) } else { p.starts_with('/') }
}
fn sep(c: char) -> bool {
    c == '/' || (WIN && c == '\\')
}
/// path.basename(p)
pub fn basename(p: &str) -> String {
    let t = p.trim_end_matches(sep);
    let t = if WIN && re!(r"^[a-zA-Z]:$").is_match(t) { "" } else { t };
    t.rsplit(sep).next().unwrap_or("").to_string()
}
/// path.dirname(p) of a resolved path (the root stays the root).
pub fn dirname(p: &str) -> String {
    Path::new(p).parent().map_or_else(|| p.to_string(), files::text)
}
/// path.resolve(p) as text.
pub fn resolve(p: &str) -> String {
    files::text(files::resolve(p))
}
/// path.join(a, b): with the system's separator, "." and ".." worked out.
pub fn join(a: &str, b: &str) -> String {
    let s = if WIN { "\\" } else { "/" };
    let joined = format!("{a}{s}{b}");
    let joined = if WIN { joined.replace('/', "\\") } else { joined };
    // (The leading pair of a network path stays.)
    let lead = if WIN && joined.starts_with("\\\\") { "\\" } else { "" };
    let mut parts: Vec<&str> = vec![];
    let rooted = joined.starts_with(s);
    for part in joined.split(s) {
        match part {
            "" | "." => {}
            ".." if parts.last().is_some_and(|l| *l != "..") => {
                parts.pop();
            }
            ".." if rooted => {}
            x => parts.push(x),
        }
    }
    let body = parts.join(s);
    if rooted {
        format!("{lead}{s}{body}")
    } else if body.is_empty() {
        ".".into()
    } else {
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn as_node_has_them() {
        assert_eq!(basename("C:\\a\\b\\"), "b");
        assert_eq!(join("C:\\code", "x"), "C:\\code\\x");
        assert_eq!(join("\\\\srv\\share", "x"), "\\\\srv\\share\\x");
        assert!(is_absolute("\\x") && is_absolute("C:/x") && !is_absolute("C:x") && !is_absolute("code/x"));
    }
}
