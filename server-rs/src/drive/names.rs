// Names: a name's ending as Node's path.extname gives it, and a free name for something new ("photo (2).jpg").
use crate::base::*;
use std::path::Path;

fn fail(why: impl Into<String>) -> Fail {
    Fail::kind("PathError", why)
}

/// path.extname: the last ".x" of a name, but not of one that only starts with a dot.
pub fn ext_name(name: &str) -> &str {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    match base.rfind('.') {
        Some(0) | None => "",
        Some(_) if base == ".." => "",
        Some(i) => &base[i..],
    }
}

/// A name for a new file or folder: "name", "name (2)", "name (3)"… as long as those don't exist. The extension
/// stays at the end ("photo (2).jpg"), and a name that already carries a counter gets a new one.
pub fn unique_name(dir: &str, name: &str) -> String {
    try_unique_name(dir, name).unwrap_or_else(|_| name.to_string())
}
pub fn try_unique_name(dir: &str, name: &str) -> Res<String> {
    if !Path::new(dir).join(name).exists() {
        return Ok(name.to_string());
    }
    let ext = ext_name(name);
    let mut stem = &name[..name.len() - ext.len()];
    if let Some(c) = re!(r"^(.*) \((\d+)\)$").captures(stem) {
        stem = c.get(1).map_or(stem, |m| &stem[m.range()]);
    }
    // (The folder's names are read once: asking the disk for each number held the program up for a fifth of a second.)
    let fold = |s: &str| if cfg!(windows) { s.to_lowercase() } else { s.to_string() };
    let taken: std::collections::HashSet<String> =
        std::fs::read_dir(dir)?.flatten().map(|d| fold(&d.file_name().to_string_lossy())).collect();
    for n in 2..10000 {
        let cand = format!("{stem} ({n}){ext}");
        if !taken.contains(&fold(&cand)) && !Path::new(dir).join(&cand).exists() {
            return Ok(cand);
        }
    }
    Err(fail("Too many names taken."))
}
