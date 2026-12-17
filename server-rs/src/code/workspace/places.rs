// Looking for a folder: the folder picker's starting points, the folders in one, and a new folder anywhere.
use super::common::*;
use super::inside::root_of;
use crate::base::*;
use crate::shared::code::{FolderEntry, FolderFile, FolderList, Place, PlaceKind};
use std::path::Path;

/// The starting points of the folder picker: home, Desktop, Documents, where the code is kept if that's plain, the drives.
pub fn places() -> Vec<Place> {
    let home = files::text(files::home());
    let mut out: Vec<Place> = vec![];
    let mut add = |p: Option<&str>, name: &str, kind: PlaceKind| {
        let Some(p) = p.filter(|p| !p.is_empty() && is_dir(p)) else { return false };
        let full = resolve(p);
        if !out.iter().any(|x| fold(&x.path) == fold(&full)) {
            out.push(Place { path: full, name: name.into(), kind });
        }
        true
    };
    add(Some(&home), "Home", PlaceKind::Home);
    // (OneDrive moves Desktop and Documents into its own folder on some computers.)
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
    let cloud = env("OneDrive").or_else(|| env("OneDriveConsumer"));
    let join = |a: &str, b: &str| files::text(Path::new(a).join(b));
    for name in ["Desktop", "Documents", "Pictures", "Downloads"] {
        if !add(Some(&join(&home, name)), name, PlaceKind::Folder) {
            if let Some(c) = &cloud {
                add(Some(&join(c, name)), name, PlaceKind::Folder);
            }
        }
    }
    for p in [
        "Documents/code",
        "code",
        "Code",
        "Documents/GitHub",
        "source/repos",
        "Projects",
        "projects",
        "dev",
        "src",
        "repos",
        "git",
    ] {
        let full = resolve(Path::new(&home).join(p));
        let base = Path::new(&full).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if add(Some(&full), &base, PlaceKind::Folder) {
            break;
        }
    }
    add(cloud.as_deref(), "OneDrive", PlaceKind::Folder);
    add(env("OneDriveCommercial").as_deref(), "OneDrive (work)", PlaceKind::Folder);
    if WIN {
        for c in b'C'..=b'Z' {
            let d = format!("{}:\\", c as char);
            if Path::new(&d).exists() {
                out.push(Place { path: d, name: format!("{}:", c as char), kind: PlaceKind::Drive });
            }
        }
    } else if cfg!(target_os = "macos") {
        if let Ok(list) = std::fs::read_dir("/Volumes") {
            for v in list.flatten() {
                let name = v.file_name().to_string_lossy().into_owned();
                add(Some(&files::text(v.path())), &name, PlaceKind::Drive);
            }
        }
    } else {
        add(Some("/"), "Computer", PlaceKind::Drive);
    }
    out
}

/// Folders of Windows itself that only get in the way of looking for a project (most can't even be opened).
fn system(name: &str) -> bool {
    re!(r"(?i)^(system volume information|recovery|config\.msi|documents and settings|application data|local settings|my documents|nethood|printhood|recent|sendto|start menu|templates|cookies|msocache|perflogs)$").is_match(name)
}

/// The folders in a folder (no path: in home). Hidden ones and the system's are left out.
pub fn folders(raw: Option<&str>, with_files: bool) -> Res<FolderList> {
    let p = match raw.filter(|r| !r.is_empty()) {
        Some(r) => root_of(Some(r))?,
        None => files::text(files::home()),
    };
    let names = std::fs::read_dir(&p).map_err(|e| {
        let e = Fail::from(e);
        let words = if matches!(e.kind, "EPERM" | "EACCES") {
            "This folder can't be opened (no permission).".to_string()
        } else {
            plain(&e).1
        };
        bad(400, &words)
    })?;
    let (mut list, mut found) = (vec![], vec![]);
    for d in names.flatten() {
        let name = d.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name.starts_with('$') || (WIN && system(&name)) {
            continue;
        }
        let full = files::text(Path::new(&p).join(&name));
        let t = d.file_type().ok();
        if t.is_some_and(|t| t.is_dir()) || (t.is_some_and(|t| t.is_symlink()) && is_dir(&full)) {
            list.push(FolderEntry { name, path: full, modified: None });
        } else if with_files && !re!(r"(?i)^(desktop\.ini|thumbs\.db|ntuser\..*)$").is_match(&name) {
            found.push(FolderFile { name, path: full, size: 0, modified: 0 });
        }
    }
    list.sort_by(|a, b| natural::compare(&a.name, &b.name));
    list.truncate(MAX_ENTRIES);
    found.sort_by(|a, b| natural::compare(&a.name, &b.name));
    found.truncate(500);
    for f in &mut list {
        if let Ok(m) = std::fs::metadata(&f.path) {
            f.modified = Some(mtime(&m) as i64);
        }
    }
    found.retain_mut(|f| match std::fs::metadata(&f.path) {
        Ok(m) => {
            (f.size, f.modified) = (m.len() as i64, mtime(&m) as i64);
            m.is_file()
        }
        Err(_) => false,
    });
    let parent = dirname(&p);
    let git = Path::new(&p).join(".git").exists();
    Ok(FolderList {
        parent: if parent == p { String::new() } else { parent },
        path: p,
        folders: list,
        files: with_files.then_some(found),
        git,
    })
}

/// POST /api/code/mkdir: one new, plain folder in a folder that exists (the picker's "New folder").
pub fn mkdir(b: &Value) -> Res<Value> {
    let parent = root_of(b.get("path").and_then(Value::as_str))?;
    let name = b.get("name").and_then(Value::as_str).map(js::trim).unwrap_or("");
    if name.is_empty() || name == "." || name == ".." {
        return Err(bad(400, "Give the folder a name."));
    }
    let refused = || bad(400, "That name can't be used for a folder.");
    if js::len(name) > 120
        || re!(r#"[<>:"/\\|?*\x00-\x1f]"#).is_match(name)
        || name.ends_with(['.', ' '])
        || re!(r"(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$").is_match(name)
    {
        return Err(refused());
    }
    let full = files::text(Path::new(&parent).join(name));
    let up = dirname(&full);
    if up != parent && fold(&up) != fold(&parent) {
        return Err(refused());
    }
    if lstat(&full).is_some() {
        return Err(bad(409, "There's already something with that name here."));
    }
    std::fs::create_dir(&full)?;
    Ok(json!({ "path": full }))
}
