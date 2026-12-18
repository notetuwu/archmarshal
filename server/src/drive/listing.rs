// One folder's entries as the page lists them (files.rs changes them): searched, folders first, sorted.
use super::files::TRASH;
use super::kinds::kind_of;
use super::safe::resolve_dir;
use crate::base::*;
use crate::shared::num::N;
use serde::ser::{Serialize, SerializeStruct, Serializer};
use std::cmp::Ordering;
use std::path::Path;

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
