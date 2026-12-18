// What Drive (routes/) does with files, all inside one drive: making folders, renaming, moving, deleting into
// .trash (listing.rs lists them). Every path from the page goes through safe.rs first. Deleting never removes anything for good: it moves
// things into <drive>/.trash, which listings leave out.
pub use super::listing::{Entry, ListOpts, entry_of, list};
use super::safe::{resolve, resolve_dir, segments_of, try_unique_name};
use crate::base::*;
use std::path::Path;

pub const TRASH: &str = ".trash";

fn plain(why: String) -> Fail {
    Fail::kind("PathError", why)
}
/// A new folder inside `rel` ("" for the Drive's top).
pub async fn mkdir(root: &str, rel: &str, name: &str) -> Res<String> {
    let dir = resolve_dir(root, rel)?;
    let clean = name.trim();
    if clean.is_empty() || clean == "." || clean == ".." {
        return Err(plain("The folder needs a name.".into()));
    }
    // The name goes through the same rules as any path: no escapes, nothing that isn't a plain name.
    if segments_of(clean)?.len() != 1 {
        return Err(plain("The folder needs a plain name.".into()));
    }
    let target = Path::new(&dir).join(try_unique_name(&dir, clean)?);
    std::fs::create_dir(&target)?;
    let top = resolve_dir(root, "")?;
    let r = target.strip_prefix(&top).map(files::text).unwrap_or_default();
    Ok(if r.is_empty() { clean.into() } else { r })
}

/// path.posix.join(rel || ".", name)
pub fn join(rel: &str, name: &str) -> String {
    let rel = if rel.is_empty() { "." } else { rel };
    let all = format!("{rel}/{name}");
    let mut out: Vec<&str> = vec![];
    for p in all.split('/') {
        match p {
            "" | "." => {}
            ".." if out.last().is_some_and(|l| *l != "..") => {
                out.pop();
            }
            p => out.push(p),
        }
    }
    let s = out.join("/");
    let s = if s.is_empty() { ".".to_string() } else { s };
    if name.ends_with('/') && s != "." { format!("{s}/") } else { s }
}

/// Rename an entry of the folder `rel`: `from` and `to` are plain names. A taken name is refused.
pub async fn rename(root: &str, rel: &str, from: &str, to: &str) -> Res<String> {
    let dir = resolve_dir(root, rel)?;
    let clean = to.trim();
    if segments_of(clean)?.len() != 1 {
        return Err(plain("A plain name, not a path.".into()));
    }
    let src = resolve(root, &join(rel, from))?;
    if !Path::new(&src).exists() {
        return Err(plain(format!("\"{from}\" isn't there.")));
    }
    let dest = Path::new(&dir).join(clean);
    if dest.exists() {
        return Err(plain(format!("There already is a \"{clean}\" here.")));
    }
    std::fs::rename(&src, &dest)?;
    Ok(clean.into())
}

/// Move entries of one folder into another (drag onto a folder). `items` are names; `to` is the folder's path.
/// Answers with what moved and the name it ended up under (a taken one gets " (2)", as an upload does).
pub async fn move_items(root: &str, rel: &str, items: &[String], to: &str) -> Res<Vec<(String, String)>> {
    resolve_dir(root, rel)?;
    let to_dir = resolve_dir(root, to)?;
    let mut done = vec![];
    for name in items {
        if segments_of(name)?.len() != 1 {
            return Err(plain("That isn't a plain name.".into()));
        }
        let src = resolve(root, &join(rel, name))?;
        if !Path::new(&src).exists() {
            return Err(plain(format!("\"{name}\" isn't there.")));
        }
        let sep = std::path::MAIN_SEPARATOR;
        if src == to_dir || src.starts_with(&format!("{to_dir}{sep}")) {
            return Err(plain(format!("\"{name}\" is already in that folder.")));
        }
        let to_name = try_unique_name(&to_dir, name)?;
        std::fs::rename(&src, Path::new(&to_dir).join(&to_name))?;
        done.push((name.clone(), to_name));
    }
    Ok(done)
}

/// Delete into .trash: each item is moved to <drive>/.trash, named so nothing is ever overwritten. Nothing is
/// removed for good; the trash is left out of listings. `items` are paths inside the drive (a folder or a file).
pub async fn trash(root: &str, items: &[String]) -> Res<Vec<String>> {
    for name in items {
        trash_one(root, name).await?;
    }
    Ok(items.to_vec())
}
/// The same for one: where in the trash it is now.
pub async fn trash_one(root: &str, name: &str) -> Res<String> {
    let trash_dir = Path::new(&resolve_dir(root, "")?).join(TRASH);
    std::fs::create_dir_all(&trash_dir)?;
    let src = resolve(root, name)?; // segments() inside resolve has refused anything that isn't plain names
    if !Path::new(&src).exists() {
        return Err(plain(format!("\"{name}\" isn't there.")));
    }
    let base_name = Path::new(&src).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let base = format!("{} {base_name}", &js::iso(js::now())[..10]);
    let td = files::text(&trash_dir);
    let dest = trash_dir.join(try_unique_name(&td, &base)?);
    std::fs::rename(&src, &dest)?;
    Ok(files::text(dest))
}
