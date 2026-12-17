// Which names are taken in a folder (with a free one for each), and copying a file or folder.
use super::common::*;
use super::paths::*;
use crate::base::*;
use crate::code::workspace::common::{bad, dirname, fold, is_dir, lstat, within};
use crate::code::workspace::inside::at;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// A name nothing in the folder has: "notes copy.md", then "notes copy 2.md"…
pub fn free_name(dir: &str, name: &str, also: &HashSet<String>) -> Res<String> {
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name, ""),
    };
    for n in 1..1000 {
        let next = format!("{stem} copy{}{ext}", if n > 1 { format!(" {n}") } else { String::new() });
        if lstat(Path::new(dir).join(&next)).is_none() && !also.contains(&fold(&next)) {
            return Ok(next);
        }
    }
    Err(bad(400, "There are too many copies with that name."))
}

pub fn check(root: &str, b: &Value) -> Res<Value> {
    let d = folder_at(root, &b["dir"])?;
    let names = b["names"].as_array().map(|n| &n[..n.len().min(2000)]).unwrap_or(&[]);
    let (mut taken, mut given) = (Vec::new(), HashSet::new());
    for raw in names {
        let name = name_of(raw)?;
        at(root, Some(&join(&d.full, name)), LINK)?;
        if lstat(Path::new(&d.full).join(name)).is_none() {
            continue;
        }
        let free = free_name(&d.full, name, &given)?;
        given.insert(fold(&free));
        taken.push(json!({ "name": name, "free": free }));
    }
    Ok(json!({ "taken": taken }))
}

pub async fn copy(root: &str, b: &Value) -> Res<Value> {
    let from_root = if js::truthy(&b["fromRoot"]) { root_in(&b["fromRoot"])? } else { root.to_string() };
    let from = at(&from_root, b["from"].as_str(), LINK)?;
    let to = at(root, b["to"].as_str(), LINK)?;
    if lstat(&from.full).is_none() {
        return Err(bad(404, "That isn't there (anymore)."));
    }
    if within(&from.full, &to.full) {
        let why = if fold(&from.full) == fold(&to.full) {
            "That would copy it onto itself."
        } else {
            "A folder can't be copied into itself."
        };
        return Err(bad(400, why));
    }
    if lstat(&to.full).is_some() {
        return Err(bad(409, "There's already something with that name.").with(json!({ "taken": true })));
    }
    if !is_dir(dirname(&to.full)) {
        return Err(bad(404, "That folder isn't there (anymore)."));
    }
    let (f, t) = (PathBuf::from(&from.full), PathBuf::from(&to.full));
    let done = heavy(move || {
        let (entries, bytes) = measure(&f);
        if entries > MAX_COPY_ENTRIES || bytes > MAX_COPY_BYTES {
            return Err(bad(
                413,
                "That's too much to copy from here (more than 20,000 files, or over 2 GB). Copy it in the file manager instead.",
            ));
        }
        copy_tree(&f, &t).map_err(|e| {
            // (Half a copy isn't left lying there.)
            let _ = remove(&t);
            Fail::from(e)
        })
    })
    .await?;
    done?;
    Ok(json!({ "ok": true, "path": to.rel }))
}
