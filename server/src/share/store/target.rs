// What a share is about on the disk: the folder or file a drive id and path name, checked through drive's safe
// functions, and whether one folder covers another.
use super::file::drive_root;
use super::ids::fid_of;
use super::never::never_shared;
use crate::base::*;
use crate::drive::{canonical_rel, is_system_disk, resolve, segments};
use crate::shared::drive_share::*;

fn joined(x: &Value) -> Res<String> {
    Ok(segments(x)?.join("/"))
}
/// True when the folder `a` (a drive-relative path, "" for a drive's top) is the folder `b` or holds it: a share of
/// `a` covers `b` and everything under it, so a guest's access to a path is the union of the shares of their address
/// whose folder covers that path. Both go through segments, so ".." and the like refuse.
pub fn covers(a: &str, b: &str) -> Res<bool> {
    let x = joined(&Value::from(a))?;
    let y = joined(&Value::from(b))?;
    Ok(x.is_empty() || y == x || y.starts_with(&format!("{x}/")))
}
/// True when a share's folder sits strictly inside another share's folder of the same drive (the one it is inherited
/// from): the share is not a root of its guest's view, it is merged into the folder above it.
pub fn contained_in(share: &ShareRecord, other: &ShareRecord) -> Res<bool> {
    Ok(other.drive == share.drive
        && other.id != share.id
        && covers(&other.rel, &share.rel)?
        && joined(&Value::from(other.rel.as_str()))? != joined(&Value::from(share.rel.as_str()))?)
}

#[derive(Clone, Debug)]
pub struct Target {
    pub full: String,
    pub dir: bool,
}
/// The folder or file a drive id and a path inside it name, checked (links and junctions refused, nothing above the
/// drive reachable). An error saying which part is gone or isn't a folder or file.
pub fn target_of(drive_id: &str, rel: &str) -> Res<Target> {
    // (The drive's own path is the person's to give; the path inside it goes through segments, so it can never leave
    // the drive — and resolve() refuses links and junctions on the way.)
    let full = resolve(&drive_root(drive_id)?, &joined(&Value::from(rel))?)?;
    let Ok(st) = std::fs::metadata(&full) else { return Err(fail!(409; "That folder isn't there.")) };
    Ok(Target { full, dir: st.is_dir() })
}

/// The folder a share is about. An error when the drive is gone or the folder isn't there any more (the share then
/// answers with that, on every request). A share of a file has no folder: this refuses it (its file answers).
pub fn share_folder(share: &ShareRecord) -> Res<String> {
    let t = share_target(share)?;
    if !t.dir {
        return Err(fail!(409; "The shared folder isn't there any more."));
    }
    Ok(t.full)
}

/// What a share is about: its folder, or its file when the share names one (a file share is read, never uploaded
/// to). The same check the share itself went through; the error when the drive or the thing is gone any more.
pub fn share_target(share: &ShareRecord) -> Res<Target> {
    let gone = |why: &str| fail!(409; "{why}");
    const GONE: &str = "The shared folder isn't there any more.";
    let t = match target_of(&share.drive, &share.rel) {
        Ok(t) => t,
        Err(e) => {
            return Err(gone(if e.message.contains("drive") {
                "That share's drive isn't set up any more."
            } else {
                GONE
            }));
        }
    };
    // (Another folder under the name of the one that was shared isn't shared. Files go by their name alone: many
    // programs save by putting a new file in the old one's place.)
    // (Nor the whole disk the system is on, should one have been made a drive and shared before it couldn't be.)
    if is_system_disk(&t.full) {
        return Err(gone("That disk can't be shared."));
    }
    // (Nor a folder that took the name of a file that was shared: until 2026-12-15 everything in it was.)
    if share.file == Some(true) && t.dir {
        return Err(gone("The shared file isn't there any more."));
    }
    if let Some(fid) = &share.fid {
        let now = fid_of(&t.full);
        if !t.dir || (!now.is_empty() && &now != fid) {
            return Err(gone(GONE));
        }
    }
    Ok(t)
}

pub struct Shareable {
    pub drive: String,
    pub rel: String,
    pub fid: String,
    pub full: String,
}
/// A folder the owner may make a link for apps to (applinks.rs): checked as create_share checks a share — inside the
/// drive, there, not the system's disk, never-shared nothing — and a folder. Its path as kept, and its number on disk.
pub fn shareable_folder(drive_in: &Value, rel_in: &Value) -> Res<Shareable> {
    let drive = if js::truthy(drive_in) { js::text(drive_in) } else { String::new() };
    if !re!(r"^[A-Za-z0-9_-]{1,40}$").is_match(&drive) {
        return Err(fail!(400; "Which drive?"));
    }
    let rel_in = if rel_in.is_null() { Value::from("") } else { rel_in.clone() };
    let rel = joined(&rel_in).map_err(|e| fail!(400; "{}", e.message))?;
    let target = target_of(&drive, &rel)?;
    let root = drive_root(&drive)?;
    if !target.dir {
        return Err(fail!(400; "A link for apps is for a folder."));
    }
    if is_system_disk(&target.full) {
        return Err(
            fail!(400; "That disk can't be shared: your system, programs and sign-ins are on it. Share single folders of it."),
        );
    }
    if never_shared(&root, &canonical_rel(&root, &rel)?)? {
        return Err(
            fail!(400; "That can't be shared: it's where passwords, keys or sign-ins are kept, Archmarshal's own data, or deleted files."),
        );
    }
    let fid = fid_of(&target.full);
    if fid.is_empty() {
        return Err(
            fail!(400; "That folder can't be told apart from others on its disk, so it can't have a link for apps."),
        );
    }
    Ok(Shareable { drive, rel, fid, full: target.full })
}
