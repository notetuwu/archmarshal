// The steps of a guest's change (edits.rs): the thing they asked to change checked, the place it would go, and the
// move itself, never over what's there.
use super::access::{Guest, Place, may_do, may_whole, place_in};
use super::store::holds_drive;
use super::upload_names::{refused_folder, refused_folder_name, refused_name};
use crate::base::*;
use crate::drive::segments;
use crate::shared::drive_share::*;

pub use super::desk::no;
pub use super::store::fold;
pub fn join(a: &str, b: &str) -> String {
    if a.is_empty() { b.to_string() } else { format!("{a}/{b}") }
}
/// The folder above a path in a drive ("" at the top).
pub fn above(at: &str) -> String {
    let mut p: Vec<&str> = at.split('/').collect();
    p.pop();
    p.join("/")
}
/// The shared folder's sharing went along (follow_move): what's shared may have changed.
pub fn changed() {
    go(super::server::shares_changed());
}
pub fn named(x: &Value) -> Res<String> {
    let s = js::text(x);
    let parts = segments(&Value::from(js::trim(&s)))?;
    if parts.len() != 1 {
        return Err(Fail::kind("PathError", "A plain name, not a path."));
    }
    Ok(parts.into_iter().next().unwrap_or_default())
}

/// A thing the guest asked to change, by its path in the share: there, not the share's own folder, not in a folder no
/// guest changes, and theirs to change with this power (all of it, for a folder). With whether it's a folder.
pub async fn thing(g: &Guest, s: &ShareRecord, power: GuestPower, rel: &str, budget: &mut i64) -> Res<(Place, bool)> {
    let at = place_in(g, s, rel)?;
    if at.file.is_some() || at.rel.is_empty() || at.inside.is_empty() {
        return Err(no(403, "The shared folder itself can't be changed from here."));
    }
    let st = std::fs::symlink_metadata(&at.full).ok();
    let Some(st) = st.filter(|m| !m.file_type().is_symlink()) else { return Err(no(404, "That isn't there.")) };
    if refused_folder(&above(&at.inside)) {
        return Err(no(403, "Nothing in this folder can be changed from here."));
    }
    // (And in the folder it lies in: a share or an override that grants this on a folder is about what's in it. The
    // folder itself is the one above's, where the guest may only look.)
    if !may_do(g, power, &s.drive, &at.root, &at.at) || !may_do(g, power, &s.drive, &at.root, &above(&at.at)) {
        return Err(no(403, refusal(power)));
    }
    let dir = st.is_dir();
    if dir && holds_drive(&at.full) {
        return Err(no(403, "That folder can't be changed from here. Ask the owner."));
    }
    if dir {
        may_whole(g, s, power, &at, budget).await?;
    }
    Ok((at, dir))
}
pub fn refusal(p: GuestPower) -> &'static str {
    match p {
        GuestPower::Delete => "You may not delete here.",
        GuestPower::Rename => "You may not rename here.",
        GuestPower::Move => "You may not move things here.",
        GuestPower::Mkdir => "You may not make folders here.",
    }
}
/// Where a thing would be under a new name: a name it may have, kept from no one, and free.
pub fn spot(g: &Guest, s: &ShareRecord, dir_rel: &str, name: &str, dir: bool) -> Res<Place> {
    // (The same names an upload is refused under: a file renamed is a file added under that name.)
    if dir {
        let why = refused_folder_name(name);
        if !why.is_empty() {
            return Err(no(403, why));
        }
    } else if !refused_name(name).is_empty() {
        return Err(no(
            403,
            "A file can't be given that name here: programs, code, names starting with a dot and names that hide what a file is aren't allowed.",
        ));
    }
    let Ok(at) = place_in(g, s, &join(dir_rel, name)) else { return Err(no(403, "That name can't be used here.")) };
    if std::path::Path::new(&at.full).exists() {
        return Err(no(409, &format!("There already is a \"{name}\" there.")));
    }
    Ok(at)
}

/// Moves a file or folder to a free place: never over what's there. A file by a hard link (refused at once when the
/// name is taken) and then its old name away; a folder, or a file on a disk without links, by a rename after the check
/// (edits.rs's line keeps other guests out meanwhile).
pub async fn put(from: &str, to: &str, dir: bool) -> Res {
    let taken = || no(409, "That name is taken.");
    if !dir {
        match std::fs::hard_link(from, to) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return Err(taken()),
            // (A disk without links, or one the file can't be linked across: by a rename after the check.)
            Err(e) if !matches!(e.kind(), std::io::ErrorKind::NotFound) => {
                if std::path::Path::new(to).exists() {
                    return Err(taken());
                }
                std::fs::rename(from, to)?;
                return Ok(());
            }
            Err(e) => return Err(e.into()),
        }
        if let Err(e) = std::fs::remove_file(from) {
            let _ = std::fs::remove_file(to);
            return Err(e.into());
        }
        return Ok(());
    }
    if std::path::Path::new(to).exists() {
        return Err(taken());
    }
    std::fs::rename(from, to)?;
    Ok(())
}
