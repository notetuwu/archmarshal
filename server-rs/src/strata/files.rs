// The files of a model that is taken away: the paths its run config names in Strata's data folder, and their size.
use crate::base::*;
use std::path::{MAIN_SEPARATOR, Path};

/// Every path a run config names inside Strata's data folder — the model's files and its pack. A config can point at a
/// file another model's config points at too (and at files nowhere near the model: the engine under components, the
/// terminal), so only paths inside the data folder are the model's own to take.
pub fn config_paths(cfg: &Value, data: &str) -> Vec<String> {
    let under = format!("{data}{MAIN_SEPARATOR}").to_lowercase();
    let mut found: Vec<String> = vec![];
    fn walk(v: &Value, under: &str, found: &mut Vec<String>) {
        match v {
            Value::String(s) => {
                if !s.is_empty() && s.to_lowercase().starts_with(under) {
                    let n = normalize(s);
                    if !found.contains(&n) {
                        found.push(n);
                    }
                }
            }
            Value::Array(a) => a.iter().for_each(|x| walk(x, under, found)),
            Value::Object(o) => o.values().for_each(|x| walk(x, under, found)),
            _ => {}
        }
    }
    walk(cfg, &under, &mut found);
    found
}
/// path.normalize: separators made the system's, "." and ".." worked out, doubled separators made one.
pub fn normalize(p: &str) -> String {
    let p = if cfg!(windows) { p.replace('/', "\\") } else { p.to_string() };
    let sep = MAIN_SEPARATOR;
    let lead = p.starts_with(sep);
    let mut parts: Vec<&str> = vec![];
    for part in p.split(sep) {
        match part {
            "" | "." => {}
            ".." if parts.last().is_some_and(|l| *l != "..") => {
                parts.pop();
            }
            _ => parts.push(part),
        }
    }
    let mut out = parts.join(&sep.to_string());
    if lead {
        out.insert(0, sep);
    }
    if p.ends_with(sep) && !out.is_empty() {
        out.push(sep);
    }
    if out.is_empty() { ".".into() } else { out }
}

/// How much room a file or folder takes.
pub fn room_of(p: &Path) -> u64 {
    fn look(q: &Path) -> u64 {
        let Ok(names) = std::fs::read_dir(q) else { return 0 };
        names
            .flatten()
            .map(|n| {
                if n.file_type().is_ok_and(|t| t.is_dir()) {
                    look(&n.path())
                } else {
                    std::fs::metadata(n.path()).map_or(0, |m| m.len())
                }
            })
            .sum()
    }
    match std::fs::metadata(p) {
        Ok(m) if !m.is_dir() => m.len(),
        Ok(_) => look(p),
        Err(_) => 0,
    }
}
