// What the parts of projects share: where they're kept, the error a route answers with, and path helpers (as Node's
// `path` has them: the checks are made on the same text).
use crate::base::{Fail, Value, files};
use crate::shared::code::CodeAllow;
use crate::store;
use std::path::PathBuf;

pub fn dir() -> PathBuf {
    store::data().join("projects")
}
pub fn trees() -> PathBuf {
    store::data().join("worktrees")
}
pub fn views() -> PathBuf {
    store::data().join("project-views")
}
pub const ALLOWS: &[CodeAllow] = &[CodeAllow::Ask, CodeAllow::Edits, CodeAllow::All, CodeAllow::Plan];
/// One of ALLOWS, as sent.
pub fn allow_of(v: &Value) -> Option<CodeAllow> {
    v.as_str().and_then(CodeAllow::parse).filter(|a| ALLOWS.contains(a))
}
/// A diff's text is cut here (the list of files is always whole).
pub const MAX_PATCH: usize = 400_000;
/// What git commits as when the person hasn't told git who they are.
pub const NEUTRAL: &[&str] = &["-c", "user.name=Archmarshal", "-c", "user.email=archmarshal@localhost"];

/// The error a route answers with: its status, and what more it carries (`conflicts`).
pub fn bad(status: u16, message: impl Into<String>) -> Fail {
    Fail::kind("Bad", message).status(status)
}
pub fn bad_with(status: u16, message: impl Into<String>, more: Value) -> Fail {
    bad(status, message).with(more)
}

pub fn is_dir(p: &str) -> bool {
    std::fs::metadata(p).is_ok_and(|m| m.is_dir())
}
pub fn fold(p: &str) -> String {
    if cfg!(windows) { p.to_lowercase() } else { p.to_string() }
}
pub const SEP: &str = if cfg!(windows) { "\\" } else { "/" };
/// path.isAbsolute
pub fn is_absolute(p: &str) -> bool {
    if cfg!(windows) {
        p.starts_with(['/', '\\']) || re!(r"^[A-Za-z]:[\\/]").is_match(p)
    } else {
        p.starts_with('/')
    }
}
/// path.resolve, as text.
pub fn resolve(p: &str) -> String {
    files::text(files::resolve(p))
}
/// path.relative(from, to)
pub fn relative(from: &str, to: &str) -> String {
    let (f, t) = (resolve(from), resolve(to));
    if fold(&f) == fold(&t) {
        return String::new();
    }
    let parts = |s: &str| s.split(['/', '\\']).filter(|x| !x.is_empty()).map(String::from).collect::<Vec<_>>();
    let (fp, tp) = (parts(&f), parts(&t));
    let n = fp.iter().zip(&tp).take_while(|(a, b)| fold(a) == fold(b)).count();
    // (Another drive: there is no way from one to the other.)
    if cfg!(windows) && n == 0 {
        return t;
    }
    let mut out: Vec<&str> = vec![".."; fp.len() - n];
    out.extend(tp[n..].iter().map(String::as_str));
    out.join(SEP)
}
/// path.join(a, b), for a `b` that's relative.
pub fn join(a: &str, b: &str) -> String {
    let b = b.replace(['/', '\\'], SEP);
    if b.is_empty() {
        return a.to_string();
    }
    let a = a.trim_end_matches(['/', '\\']);
    let joined = format!("{a}{SEP}{b}");
    // (Like Node's normalize: a trailing separator stays.)
    let trail = joined.ends_with(SEP);
    let mut out = resolve(&joined);
    if trail && !out.ends_with(SEP) {
        out.push_str(SEP);
    }
    out
}
/// `child` lies inside `parent` (not the same).
pub fn within(parent: &str, child: &str) -> bool {
    let r = relative(parent, child);
    !r.is_empty() && r != ".." && !r.starts_with(&format!("..{SEP}")) && !is_absolute(&r)
}
pub fn short(chat_id: &str) -> String {
    let s: String = chat_id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
    s.chars().take(8).collect()
}
