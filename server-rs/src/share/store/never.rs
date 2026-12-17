// What is never shared, whatever a share says: trash and recycle bins, Archmarshal's own data folders and where
// programs keep keys and sign-ins; and whether a folder is (or holds) one of the owner's drives.
use super::file::{drives_now, fold, real};
use crate::base::*;
use crate::drive::{is_private, is_private_root};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{MAIN_SEPARATOR_STR as SEP, Path};

/// Whether a folder is one of the owner's drives, or holds one: a folder of a disk can be a drive of its own as well.
pub fn holds_drive(full: &str) -> bool {
    let real_of = |p: &str| fold(&real(p).unwrap_or_else(|_| files::text(files::resolve(p))));
    let top = real_of(full);
    drives_now().iter().any(|d| {
        let p = real_of(&d.path);
        p == top || p.starts_with(&format!("{top}{SEP}"))
    })
}

// What no guest ever gets, whatever is shared: the drive's trash and the disk's own recycle bin (the owner's deleted
// files, those of folders a guest has no access to included; a whole disk may be shared) and Archmarshal's own data
// folder (its keys, chats, and the sessions of this very server).
fn bin(name: &str) -> bool {
    re!(r"(?i)^(\.trash|\$recycle\.bin|recycler|system volume information|\.trashes|\.trash-\d+)$").is_match(name)
}
thread_local! {
    static OWN: RefCell<String> = const { RefCell::new(String::new()) };
    /// Whether a folder is Archmarshal's data, remembered for a minute.
    static KNOWN: RefCell<HashMap<String, (bool, i64)>> = RefCell::default();
}
/// Whether a folder is Archmarshal's data: this copy's, or another's on this computer (known by the files in it).
fn own_data(dir: &str) -> bool {
    if OWN.with_borrow(String::is_empty)
        && let Ok(r) = real(&files::text(crate::store::data()))
    {
        OWN.set(fold(&r));
    }
    if OWN.with_borrow(|o| *o == fold(dir)) {
        return true;
    }
    let now = js::now();
    if let Some((is, at)) = KNOWN.with_borrow(|k| k.get(dir).copied())
        && now - at < 60_000
    {
        return is;
    }
    let has = |f: &str| Path::new(dir).join(f).exists();
    let is = has("settings.json")
        && ["running.json", "remote.json", "google.json", "drive-shares.json"].iter().any(|f| has(f));
    KNOWN.with_borrow_mut(|k| {
        if k.len() > 20_000 {
            k.clear();
        }
        k.insert(dir.to_string(), (is, now));
    });
    is
}
/// True for a path of a drive (its real spelling, drive's canonical_rel) that is never shared: deleted files,
/// Archmarshal's data, and where programs keep keys and sign-ins (drive's is_private).
pub fn never_shared(root: &str, at: &str) -> Res<bool> {
    let parts: Vec<&str> = at.split('/').filter(|s| !s.is_empty()).collect();
    if parts.iter().any(|x| bin(x)) {
        return Ok(true);
    }
    let mut dir = real(root)?;
    if is_private_root(&dir) {
        return Ok(true);
    }
    // (The drive itself may sit inside the data folder.)
    let mut d = Path::new(&dir).to_path_buf();
    loop {
        if own_data(&files::text(&d)) {
            return Ok(true);
        }
        match d.parent() {
            Some(p) if p != d => d = p.to_path_buf(),
            _ => break,
        }
    }
    for x in parts {
        dir = files::text(Path::new(&dir).join(x));
        if is_private(x, &dir) || own_data(&dir) {
            return Ok(true);
        }
    }
    Ok(false)
}
/// The same for one entry of a folder that isn't kept back itself (`folder`: its real path): a listing asks this for
/// every entry, so it doesn't start from the drive's top each time.
pub fn never_shared_in(folder: &str, name: &str, dir: bool) -> bool {
    let full = files::text(Path::new(folder).join(name));
    bin(name) || is_private(name, &full) || (dir && own_data(&full))
}
