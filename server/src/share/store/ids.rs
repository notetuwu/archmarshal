// What a file or folder is whatever it's called (its number on the disk, when it was made), so an override stays with
// the folder it was set on when that is renamed or moved.
//
// An override belongs to the folder it was set on, not to its name: it's kept with that folder's number on the disk
// (`fid`), and holds wherever the folder is found, so renaming or moving it in Explorer doesn't open it up. Its path
// holds too: a new folder under the old name is as closed as the old one was.
use super::file::{drive_root, fold, real};
use crate::base::*;
use crate::drive::{resolve, segments};
use crate::shared::drive_share::OverrideRecord;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;

/// What a file or folder is, whatever it's called. `fid`: its number on its disk. `born`: for a file, when it was made, to
/// the fraction of a second, which most programs keep when they save by putting a new file in the old one's place. Each
/// "" when it can't be told. (Written as Node wrote them: the volume's serial and the file's index, and nanoseconds.)
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Id {
    pub fid: String,
    pub born: String,
}
pub fn id_of(full: &str) -> Id {
    let Ok(m) = std::fs::symlink_metadata(full) else { return Id::default() };
    let Some((dev, ino)) = number(full, &m) else { return Id::default() };
    let born = m
        .created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .filter(|n| *n > 0 && m.is_file());
    Id {
        fid: if ino != 0 { format!("{dev}:{ino}") } else { String::new() },
        born: born.map(|n| format!("{dev}:{n}")).unwrap_or_default(),
    }
}
#[cfg(unix)]
pub fn number(_: &str, m: &std::fs::Metadata) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    Some((m.dev(), m.ino()))
}
#[cfg(windows)]
pub fn number(full: &str, _: &std::fs::Metadata) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Storage::FileSystem::*;
    let wide: Vec<u16> = std::ffi::OsStr::new(full).encode_wide().chain([0]).collect();
    // SAFETY: a path ending in 0, and a handle closed before it goes.
    unsafe {
        let h = CreateFileW(
            windows::core::PCWSTR(wide.as_ptr()),
            FILE_READ_ATTRIBUTES.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT,
            None,
        )
        .ok()?;
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        let ok = GetFileInformationByHandle(h, &mut info).is_ok();
        let _ = CloseHandle(h);
        ok.then(|| {
            (
                u64::from(info.dwVolumeSerialNumber),
                (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
            )
        })
    }
}
pub fn fid_of(full: &str) -> String {
    id_of(full).fid
}
/// What one request has looked up already: files and folders, a drive's real folder, the override set at a folder, and
/// where overrides are on this computer.
#[derive(Default)]
pub struct Seen {
    pub ids: RefCell<HashMap<String, Id>>,
    pub tops: RefCell<HashMap<String, String>>,
    pub at: RefCell<HashMap<String, Option<OverrideRecord>>>,
    pub places: RefCell<HashMap<(String, String, String), String>>,
}
pub fn new_seen() -> Seen {
    Seen::default()
}
/// Numbers a file had before are kept with when it was made: some disks give a number to another file later.
const WAS_MAX: usize = 10;
fn ext(p: &str) -> String {
    let name = p.rsplit(['/', '\\']).next().unwrap_or("");
    match name.rfind('.') {
        Some(i) if i > 0 => name[i..].to_lowercase(),
        _ => String::new(),
    }
}
/// Whether the file or folder at `full` (`id`: what it is) is the one an override was set on, whatever it's called now.
pub fn is_on(o: &OverrideRecord, full: &str, id: &Id, seen: Option<&Seen>) -> bool {
    if id.fid.is_empty() {
        return false;
    }
    if o.fid.as_deref() == Some(&id.fid) {
        return true;
    }
    let was = o.was.as_deref().unwrap_or(&[]);
    if o.born.is_none() && was.is_empty() {
        return false;
    }
    if id.born.is_empty() {
        return false;
    }
    if was.contains(&format!("{}|{}", id.fid, id.born)) {
        return true;
    }
    // (By when it was made alone: only with its own place empty, and never where files made in the same moment, as a zip
    // unpacked, would be taken for it.)
    o.sole == Some(true)
        && o.born.as_deref() == Some(&id.born)
        && ext(full) == ext(&o.rel)
        && !Path::new(&place_of(o, seen)).exists()
}
/// Whether no other file in its folder was made at the same moment (in a very large folder: not looked at, so no).
pub fn is_sole(full: &str, born: &str) -> bool {
    let p = Path::new(full);
    let (Some(dir), Some(me)) = (p.parent(), p.file_name()) else { return false };
    let Ok(rd) = std::fs::read_dir(dir) else { return false };
    let names: Vec<_> = rd.filter_map(|e| e.ok().map(|e| e.file_name())).collect();
    !born.is_empty()
        && names.len() <= 5000
        && !names.iter().any(|n| n != me && id_of(&files::text(dir.join(n))).born == born)
}
/// The same for changing an override or taking it away: one whose own file is still in its place is about that one, not
/// about another made at the same moment.
pub fn is_itself(o: &OverrideRecord, full: &str, id: &Id) -> bool {
    is_on(o, full, id, None) && (o.fid.as_deref() == Some(&id.fid) || !Path::new(&place_of(o, None)).exists())
}
/// Where an override's file is a new one (a program saved it anew), it's the new one's as well. A folder isn't followed
/// that way: another folder under the old name is another folder.
pub fn follow_saved(o: &mut OverrideRecord) -> bool {
    let Ok(root) = drive_root(&o.drive) else { return false };
    let Ok(full) = resolve(&root, &o.rel) else { return false }; // the drive or the path is gone
    let Id { fid, born } = id_of(&full);
    if fid.is_empty() || born.is_empty() || (o.fid.as_deref() == Some(&fid) && o.born.as_deref() == Some(&born)) {
        return false;
    }
    if o.fid.as_ref().is_some_and(|f| *f != fid) && o.born.is_none() {
        return false; // (It was set on a folder: this file only has its name.)
    }
    if let (Some(f), Some(b)) = (&o.fid, &o.born)
        && *f != fid
    {
        let mut was = vec![format!("{f}|{b}")];
        was.extend(o.was.take().unwrap_or_default());
        was.truncate(WAS_MAX);
        o.was = Some(was);
    }
    o.sole = Some(is_sole(&full, &born));
    o.fid = Some(fid);
    o.born = Some(born);
    true
}
/// Where an override's path is on this computer, whichever drive it was set through ("" when that drive is gone).
pub fn place_of(o: &OverrideRecord, seen: Option<&Seen>) -> String {
    let key = (o.id.clone(), o.drive.clone(), o.rel.clone());
    if let Some(p) = seen.and_then(|s| s.places.borrow().get(&key).cloned()) {
        return p;
    }
    let p = (|| -> Res<String> {
        let mut at = std::path::PathBuf::from(real(&drive_root(&o.drive)?)?);
        for s in segments(&Value::String(o.rel.clone()))? {
            at.push(s);
        }
        Ok(fold(&files::text(at)))
    })()
    .unwrap_or_default();
    if let Some(s) = seen {
        s.places.borrow_mut().insert(key, p.clone());
    }
    p
}
