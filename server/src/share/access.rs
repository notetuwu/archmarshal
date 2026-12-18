// What a guest may reach, and where a path of theirs lands: the checks of the share server, all of them here and nowhere
// else. They're made in Archmarshal's own process (desk/), never in the one that answers the internet (guest/).
//
// EVERY path goes through one place, place_in(): drive's safe functions keep it inside the share's folder, and then, by
// its real spelling on the disk, it must not be never-shared (the trash, Archmarshal's own data; store/) nor closed to
// this guest by a "none" override. Listings are filtered by the same check (kept()). A route that reads a path any other
// way is a hole.
//
// What a guest may do at a path: the override there when there is one, else the union of their shares.
use super::desk::no;
use super::store::*;
use super::tokens::session_email;
use crate::base::*;
use crate::drive::{canonical_rel, resolve, resolve_dir, segments};
use crate::shared::drive_share::*;
use std::path::{Path, PathBuf};

pub use super::app_visitor::{AppVisitor, app_visitor, in_link, owner_share, owner_shares};

pub const GONE: &str = "That isn't there.";

/// The signed-in guest: the address their cookie signs in, the shares it reaches and the overrides over them (read
/// fresh, every request — a share taken away or an override removed is gone from here at once).
#[derive(Clone)]
pub struct Guest {
    pub email: String,
    pub shares: Vec<ShareRecord>,
    pub overrides: Vec<OverrideRecord>,
    pub seen: Rc<Seen>,
}
/// None when the cookie isn't one of ours.
pub fn guest_of(cookie: &str) -> Res<Option<Guest>> {
    match session_email(cookie) {
        Some(email) => guest_now(&email).map(Some),
        None => Ok(None),
    }
}
/// The same guest as they stand now, for what waited since they were looked up (a change in line, edits.rs).
pub fn guest_now(email: &str) -> Res<Guest> {
    let e = Value::from(email);
    Ok(Guest {
        email: email.into(),
        shares: shares_with_email(&e)?,
        overrides: overrides_of(&e)?,
        seen: Rc::new(new_seen()),
    })
}

fn at_override(g: &Guest, drive: &str, root: &str, at: &str) -> Option<OverrideRecord> {
    override_at(&g.overrides, drive, root, at, Some(&g.seen))
}
/// Whether a path of a drive (its real spelling) is kept from this guest: never shared with anyone, or closed to them.
pub fn hidden(g: &Guest, drive: &str, root: &str, at: &str) -> Res<bool> {
    Ok(never_shared(root, at)? || at_override(g, drive, root, at).is_some_and(|o| o.role == OverrideRole::None))
}
fn covering(x: &ShareRecord, drive: &str, at: &str) -> bool {
    x.drive == drive && covers(&x.rel, at).unwrap_or(false) && holds(x)
}
/// Whether this guest may add files at a path of a drive: the override there says, else the union of their shares.
pub fn may_upload(g: &Guest, drive: &str, root: &str, at: &str) -> bool {
    match at_override(g, drive, root, at) {
        Some(o) => o.role == OverrideRole::Upload,
        None => g.shares.iter().any(|x| x.role == ShareRole::Upload && covering(x, drive, at)),
    }
}
/// Whether this guest may do one of the powers (delete, rename, move, mkdir) at a path of a drive: the override there
/// says (its own `may`, whatever the shares give), else the union of their folder shares that grant it.
pub fn may_do(g: &Guest, power: GuestPower, drive: &str, root: &str, at: &str) -> bool {
    let has = |m: &Option<Vec<GuestPower>>| m.as_ref().is_some_and(|m| m.contains(&power));
    match at_override(g, drive, root, at) {
        Some(o) => o.role != OverrideRole::None && has(&o.may),
        None => g.shares.iter().any(|x| x.file != Some(true) && has(&x.may) && covering(x, drive, at)),
    }
}
/// Everything a guest may do in a folder of theirs (its listing tells the page).
pub fn may_in(g: &Guest, s: &ShareRecord, at: &Place, refused: bool) -> GuestMay {
    let open = at.file.is_none() && !refused;
    let can = |p| open && may_do(g, p, &s.drive, &at.root, &at.at);
    GuestMay {
        upload: open && may_upload(g, &s.drive, &at.root, &at.at),
        delete: can(GuestPower::Delete),
        rename: can(GuestPower::Rename),
        moving: can(GuestPower::Move),
        mkdir: can(GuestPower::Mkdir),
    }
}
/// The most a folder may hold for a guest to delete, rename or move it whole — all the folders of one request together
/// (`budget`), so one request can't have this computer walk 200 large folders.
pub const WHOLE_MAX: i64 = 5000;
/// Whether a guest may delete, rename or move a folder whole (`at`, a folder of theirs): only when they may do so with
/// everything in it as well — nothing in it is kept from them (never shared, or closed by an override) and no override
/// further down takes that power away. Otherwise they'd take along what they may not touch. Links in it aren't
/// followed (they go along as links). An error saying why not.
pub async fn may_whole(g: &Guest, s: &ShareRecord, power: GuestPower, at: &Place, budget: &mut i64) -> Res {
    let mut top = PathBuf::from(real(&at.root)?);
    top.extend(at.at.split('/').filter(|p| !p.is_empty()));
    let mut seen = 0usize;
    let unreadable = || no(409, "That folder can't be read through.");
    // (Depth first, each folder in the order it lists its entries, as the TypeScript walked.)
    let mut stack = vec![(std::fs::read_dir(&top).map_err(|_| unreadable())?, top, at.at.clone())];
    while let Some((rd, dir, rel)) = stack.last_mut() {
        let Some(e) = rd.next() else {
            stack.pop();
            continue;
        };
        let e = e.map_err(|_| unreadable())?;
        *budget -= 1;
        if *budget < 0 {
            return Err(no(403, "That holds too much to change at once from here. Ask the owner."));
        }
        seen += 1;
        if seen % 100 == 0 {
            tokio::task::yield_now().await;
        }
        let is_dir = e.file_type().is_ok_and(|t| t.is_dir());
        let name = files::text(e.file_name());
        let here = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        if never_shared_in(&files::text(&*dir), &name, is_dir) || !may_do(g, power, &s.drive, &at.root, &here) {
            return Err(no(403, "Something in that folder isn't yours to change, so the folder can't be either."));
        }
        if is_dir {
            let inner = dir.join(&name);
            stack.push((std::fs::read_dir(&inner).map_err(|_| unreadable())?, inner, here));
        }
    }
    Ok(())
}
/// Whether a share still stands: its folder is there, and is the one that was shared (not another that took its name).
fn holds(s: &ShareRecord) -> bool {
    share_target(s).is_ok()
}

/// Where a guest's path lands under one of their shares. THE check of this server: every route takes its path from
/// here. `full` is what's opened; `at` the path in the drive and `inside` the one under the share, as the disk spells
/// them; `root` the drive's folder; `folder` and `rel` the share's folder and the path as asked; `file` the one file of a
/// file share (which holds nothing else). An error when the path leaves the share or is kept from them ("isn't there",
/// the same as for one that really isn't).
#[derive(Clone, Debug, Default)]
pub struct Place {
    pub full: String,
    pub at: String,
    pub inside: String,
    pub root: String,
    pub folder: String,
    pub rel: String,
    pub file: Option<String>,
}
pub fn place_in(g: &Guest, s: &ShareRecord, given: &str) -> Res<Place> {
    let t = share_target(s)?;
    let root = drive_root(&s.drive)?;
    let rel = segments(&Value::from(given))?.join("/");
    let top = canonical_rel(&root, &s.rel)?;
    if !t.dir {
        let p = Path::new(&t.full);
        let name = p.file_name().map(files::text).unwrap_or_default();
        if (!rel.is_empty() && rel != name) || hidden(g, &s.drive, &root, &top)? {
            return Err(no(404, GONE));
        }
        let folder = p.parent().map(files::text).unwrap_or_default();
        return Ok(Place { full: t.full.clone(), at: top, inside: String::new(), root, folder, rel, file: Some(name) });
    }
    let full = resolve(&t.full, &rel)?; // (Refuses what leaves the share's folder, and links.)
    let mut all = segments(&Value::from(s.rel.as_str()))?;
    all.extend(segments(&Value::from(rel.as_str()))?);
    let at = canonical_rel(&root, &all.join("/"))?;
    if hidden(g, &s.drive, &root, &at)? {
        return Err(no(404, GONE));
    }
    let inside = if top.is_empty() { at.clone() } else { js::from(&at, js::len(&top) as isize + 1).to_string() };
    Ok(Place { full, at, inside, root, folder: t.full, rel, file: None })
}

/// The same, for a folder that must be there.
pub fn folder_in(g: &Guest, s: &ShareRecord, given: &str) -> Res<Place> {
    let at = place_in(g, s, given)?;
    if at.file.is_none() {
        resolve_dir(&at.folder, &at.rel)?;
    }
    Ok(at)
}

/// Which entries of a folder (`at`) this guest may know of: their places in `entries`.
pub async fn kept(g: &Guest, s: &ShareRecord, at: &Place, entries: &[(String, bool)]) -> Res<Vec<usize>> {
    let mut out = vec![];
    let mut folder = PathBuf::from(real(&at.root)?);
    folder.extend(at.at.split('/').filter(|p| !p.is_empty()));
    let folder = files::text(folder);
    for (i, (name, dir)) in entries.iter().enumerate() {
        if i % 100 == 99 {
            tokio::task::yield_now().await; // (Others get their turn in between.)
        }
        let here = if at.at.is_empty() { name.clone() } else { format!("{}/{name}", at.at) };
        if !never_shared_in(&folder, name, *dir)
            && at_override(g, &s.drive, &at.root, &here).is_none_or(|o| o.role != OverrideRole::None)
        {
            out.push(i);
        }
    }
    Ok(out)
}
