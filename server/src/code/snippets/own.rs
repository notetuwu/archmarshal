// The person's own snippets (one file in the data folder) and a folder's own (.vscode/*.code-snippets).
use super::common::{MAX_FILE, MAX_FOLDER_FILES, Snippets, bad, clean, file};
use super::jsonc::parse_jsonc;
use crate::base::files::{resolve, text};
use crate::base::*;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub fn read_own() -> Res<Snippets> {
    let f = file();
    let t = match fs::read(&f) {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Map::new()),
        Err(e) => return Err(bad(500, format!("The snippets couldn't be read: {}", Fail::from(e).message))),
    };
    parse_jsonc(&t)
        .and_then(|v| clean(&v, false))
        .map_err(|e| bad(500, format!("The snippets file ({}) isn't JSON that can be read: {}", text(&f), e.message)))
}

/// path.isAbsolute
fn absolute(s: &str) -> bool {
    if cfg!(windows) {
        let b = s.as_bytes();
        s.starts_with(['\\', '/']) || (b.len() >= 3 && b[1] == b':' && matches!(b[2], b'\\' | b'/'))
    } else {
        s.starts_with('/')
    }
}
/// fs.realpathSync, without Windows' "\\?\" in front.
fn real(p: &Path) -> std::io::Result<PathBuf> {
    let r = text(fs::canonicalize(p)?);
    Ok(PathBuf::from(match (r.strip_prefix(r"\\?\UNC\"), r.strip_prefix(r"\\?\")) {
        (Some(u), _) => format!(r"\\{u}"),
        (None, Some(p)) => p.to_string(),
        _ => r,
    }))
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
fn within(parent: &Path, child: &Path) -> bool {
    let (p, c) = (parts(parent), parts(child));
    c.len() >= p.len() && c[..p.len()] == p[..]
}

/// A folder's own snippets. Only files that are really in the folder's .vscode are read: not what a link there leads
/// to outside the folder.
pub fn read_folder(raw: Option<&str>) -> Res<Value> {
    let raw = match raw {
        Some(s) if !js::trim(s).is_empty() && !s.contains('\0') && absolute(s) => s,
        _ => return Err(bad(400, "Say which folder: its full path.")),
    };
    let root = resolve(raw);
    let gone = || bad(400, "That folder doesn't exist (anymore).");
    if !fs::metadata(&root).is_ok_and(|m| m.is_dir()) {
        return Err(gone());
    }
    let real_root = real(&root).map_err(|_| gone())?;
    let dir = root.join(".vscode");
    let Ok(list) = fs::read_dir(&dir) else { return Ok(json!({ "files": [] })) };
    let mut names: Vec<String> = list.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    names.retain(|n| re!(r"(?i)\.code-snippets$").is_match(n));
    names.sort();
    let mut files = vec![];
    for name in names.into_iter().take(MAX_FOLDER_FILES) {
        let full = dir.join(&name);
        let file = format!(".vscode/{name}");
        let read = || -> Res<Option<Value>> {
            if !within(&real_root, &real(&full)?) {
                return Ok(None);
            }
            let st = fs::metadata(&full)?;
            if !st.is_file() {
                return Ok(None);
            }
            if st.len() > MAX_FILE {
                let error = "It's too big to read (over 1 MB).";
                return Ok(Some(json!({ "file": file, "snippets": {}, "error": error })));
            }
            let t = String::from_utf8_lossy(&fs::read(&full)?).into_owned();
            Ok(Some(json!({ "file": file, "snippets": clean(&parse_jsonc(&t)?, false)? })))
        };
        match read() {
            Ok(Some(v)) => files.push(v),
            Ok(None) => {}
            Err(e) => {
                let error = format!("It can't be read: {}", e.message);
                files.push(json!({ "file": file, "snippets": {}, "error": error }));
            }
        }
    }
    Ok(json!({ "files": files }))
}
