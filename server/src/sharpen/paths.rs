// The paths a message names that are there on this computer (a file, or a folder and what's in it).
use super::folder::{entries, guard_of};
use crate::base::*;
use crate::code::{Scope, hidden};
use std::fs;
use std::path::Path;

/// A place the message's paths are looked for in, with what's kept from the model there.
pub struct Base {
    pub folder: String,
    pub guard: Scope,
}

/// path.isAbsolute, as Node has it on this system ("\x" and "/x" are absolute on Windows too).
pub fn is_absolute(p: &str) -> bool {
    if cfg!(windows) { p.starts_with(['/', '\\']) || re!(r"^[A-Za-z]:[\\/]").is_match(p) } else { p.starts_with('/') }
}
/// path.dirname
fn dirname(p: &str) -> String {
    Path::new(p).parent().map(files::text).filter(|d| !d.is_empty()).unwrap_or_else(|| p.to_string())
}
/// path.parse(p).root
fn root_of(p: &str) -> String {
    Path::new(p).ancestors().last().map(files::text).unwrap_or_default()
}

/// The paths the message names that are there (a file, or a folder and what's in it), looked for where it's worked on
/// and in the places it names.
pub fn named_paths(text: &str, bases: &[Base]) -> Vec<String> {
    let mut said: Vec<String> = vec![];
    let pattern = re!(r#"["'`]([^"'`\n]{2,200})["'`]|((?:[A-Za-z]:)?[~\w.-]*[\\/][\w.\\/-]*[\w-])"#);
    for m in pattern.captures_iter(text) {
        let t = js::trim(m.get(1).or(m.get(2)).map_or("", |g| g.as_str()));
        if t.contains(['/', '\\']) && !re!(r"(?i)^https?:|^//").is_match(t) && !said.iter().any(|s| s == t) {
            said.push(t.to_string());
        }
    }
    let mut out = vec![];
    for t in said.iter().take(12) {
        let abs = if re!(r"^~[\\/]").is_match(t) {
            files::text(files::home().join(js::from(t, 2)))
        } else if cfg!(windows) && re!(r"(?i)^/[a-z]/").is_match(t) {
            format!("{}:{}", &t[1..2], &t[2..])
        } else {
            t.clone()
        };
        let tries: Vec<String> = if is_absolute(&abs) {
            vec![abs]
        } else {
            let mut v = vec![];
            for b in bases {
                v.push(files::text(files::resolve(Path::new(&b.folder).join(&abs))));
                v.push(files::text(files::resolve(Path::new(&dirname(&b.folder)).join(&abs))));
            }
            v
        };
        for full in tries {
            if hidden(&guard_of(&root_of(&full), None), &full) || bases.iter().any(|b| hidden(&b.guard, &full)) {
                break;
            }
            let Ok(st) = fs::metadata(&full) else { continue };
            if st.is_dir() {
                let mut names = entries(Path::new(&full)).unwrap_or_default();
                names.retain(|n| !re!(r"^(\.git|node_modules)$").is_match(n.trim_end_matches('/')));
                names.sort();
                let held = if names.is_empty() {
                    ", empty".to_string()
                } else {
                    let more = if names.len() > 20 { ", …" } else { "" };
                    format!(", holding {}{more}", names[..names.len().min(20)].join(", "))
                };
                out.push(format!("\"{t}\" is the folder {full}{held}"));
            } else {
                let size = st.len();
                let size = if size < 1024 {
                    format!("{size} bytes")
                } else {
                    format!("{} KB", (size as f64 / 1024.0).round())
                };
                out.push(format!("\"{t}\" is the file {full} ({size})"));
            }
            break;
        }
        if out.len() >= 8 {
            break;
        }
    }
    out
}
