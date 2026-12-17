// What Drive (routes/) does with files, all inside one drive: listing, making folders, renaming, moving, deleting into
// .trash. Every path from the page goes through safe.rs first. Deleting never removes anything for good: it moves
// things into <drive>/.trash, which listings leave out.
use super::kinds::kind_of;
use super::safe::{resolve, resolve_dir, segments_of, try_unique_name};
use crate::base::*;
use crate::shared::num::N;
use serde::ser::{Serialize, SerializeStruct, Serializer};
use std::cmp::Ordering;
use std::path::Path;

pub const TRASH: &str = ".trash";

/// One entry of a folder (as shared/drive.rs's DriveEntry: `size` is -1 for a folder).
#[derive(Clone, Debug, Default)]
pub struct Entry {
    pub name: String,
    pub dir: bool,
    pub size: u64,
    pub mtime: f64,
    pub ctime: f64,
    pub kind: String,
    pub has_kids: bool,
}
impl Serialize for Entry {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut o = s.serialize_struct("Entry", 7)?;
        o.serialize_field("name", &self.name)?;
        o.serialize_field("dir", &self.dir)?;
        o.serialize_field("size", &if self.dir { -1 } else { self.size as i64 })?;
        o.serialize_field("mtime", &N(self.mtime))?;
        o.serialize_field("ctime", &N(self.ctime))?;
        o.serialize_field("kind", &self.kind)?;
        o.serialize_field("hasKids", &self.has_kids)?;
        o.end()
    }
}
#[derive(Clone, Debug, Default)]
pub struct ListOpts {
    pub q: String,
    /// "name", "date" or "size" ("": name)
    pub sort: String,
    pub desc: Option<bool>,
}
fn plain(why: String) -> Fail {
    Fail::kind("PathError", why)
}
/// birthtimeMs, or mtimeMs where there's none.
fn times(st: &std::fs::Metadata) -> (f64, f64) {
    let m = js::ms(st.modified());
    let c = js::ms(st.created());
    (m, if c != 0.0 { c } else { m })
}

/// One file as a folder's list has it, or None when it isn't there.
pub async fn entry_of(dir: &str, name: &str) -> Option<Entry> {
    let st = std::fs::symlink_metadata(Path::new(dir).join(name)).ok().filter(|s| s.is_file())?;
    let (mtime, ctime) = times(&st);
    Some(Entry { name: name.into(), dir: false, size: st.len(), mtime, ctime, kind: kind_of(name), has_kids: false })
}

/// One folder's entries: search (in this folder only), then folders first, then by the sort asked for.
pub async fn list(root: &str, rel: &str, o: ListOpts) -> Res<Vec<Entry>> {
    let dir = resolve_dir(root, rel)?;
    heavy(move || list_in(&dir, &o)).await?
}
fn list_in(dir: &str, o: &ListOpts) -> Res<Vec<Entry>> {
    let q = o.q.to_lowercase();
    let mut out = vec![];
    for de in std::fs::read_dir(dir)?.flatten() {
        let name = de.file_name().to_string_lossy().into_owned();
        if name == TRASH {
            continue; // the trash is the app's own, not shown among the files
        }
        if !q.is_empty() && !name.to_lowercase().contains(&q) {
            continue;
        }
        let Ok(st) = std::fs::symlink_metadata(de.path()) else { continue }; // gone meanwhile
        if st.file_type().is_symlink() {
            continue; // links are never followed or shown
        }
        // Whether a folder holds anything, so the page can draw it full or empty at a glance.
        let is_dir = st.is_dir();
        let has_kids = is_dir
            && std::fs::read_dir(de.path()).is_ok_and(|mut r| r.any(|k| k.is_ok_and(|k| k.file_name() != TRASH)));
        let (mtime, ctime) = times(&st);
        let kind = if is_dir { "folder".into() } else { kind_of(&name) };
        out.push(Entry { name, dir: is_dir, size: if is_dir { 0 } else { st.len() }, mtime, ctime, kind, has_kids });
    }
    let asc = o.desc != Some(true);
    out.sort_by(|a, b| {
        if a.dir != b.dir {
            return if a.dir { Ordering::Less } else { Ordering::Greater };
        }
        let size = |e: &Entry| if e.dir { -1.0 } else { e.size as f64 };
        let c = match o.sort.as_str() {
            "date" => a.mtime.partial_cmp(&b.mtime).unwrap_or(Ordering::Equal),
            "size" => size(a).partial_cmp(&size(b)).unwrap_or(Ordering::Equal),
            _ => natural::compare(&a.name, &b.name),
        };
        if asc { c } else { c.reverse() }
    });
    Ok(out)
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
