// Making, changing and taking away shares, following the owner's moves in Drive, and when a guest last came.
use super::checks::{closed_at, file_only, powers_asked};
use super::file::{Store, clean_email, drive_root, email_ok, fold, read_all, write_all};
use super::ids::fid_of;
use super::never::never_shared;
use super::override_at::override_at;
use super::overrides::new_id;
use super::read::overrides_of;
use super::target::{share_target, target_of};
use crate::base::*;
use crate::drive::{canonical_rel, is_system_disk, segments};
use crate::share::applinks::{Which, drop_links, follow_links};
use crate::share::applinks_follow::WasShare;
use crate::share::tokens::{drop_invites, drop_sessions};
use crate::shared::drive_share::*;
use std::cell::Cell;

/// A share for a folder or a file with an email: the same drive, path and address again only changes its role (and,
/// when named, what else they may do).
pub fn create_share(drive: &Value, rel: &Value, email: &Value, role: &Value, may: &Value) -> Res<ShareRecord> {
    let email = clean_email(email);
    if !email_ok(&email) {
        return Err(fail!(400; "That email isn't a valid address."));
    }
    let drive = if js::truthy(drive) { js::text(drive) } else { String::new() };
    if !re!(r"^[A-Za-z0-9_-]{1,40}$").is_match(&drive) {
        return Err(fail!(400; "Which drive?"));
    }
    let rel = segments(rel)?.join("/"); // refuses .., absolute paths, links: only paths inside the drive
    let target = target_of(&drive, &rel)?; // the folder or file must be there to be shared
    let root = drive_root(&drive)?;
    let at = canonical_rel(&root, &rel)?;
    if is_system_disk(&target.full) {
        return Err(
            fail!(400; "That disk can't be shared: your system, programs and sign-ins are on it. Share single folders of it."),
        );
    }
    if never_shared(&root, &at)? {
        return Err(
            fail!(400; "That can't be shared: it's where passwords, keys or sign-ins are kept, Archmarshal's own data, or deleted files."),
        );
    }
    let shut = override_at(&overrides_of(&Value::from(email.as_str()))?, &drive, &root, &at, None);
    if let Some(shut) = shut.filter(|s| s.role == OverrideRole::None) {
        return Err(closed_at(&shut, &email));
    }
    // (A share of a file is its view of that one file: an upload has no meaning there, so it stays "view".)
    let role = if target.dir && role == "upload" { ShareRole::Upload } else { ShareRole::View };
    let may = powers_asked(may)?;
    if may.as_ref().is_some_and(|m| !m.is_empty()) && !target.dir {
        return Err(file_only());
    }
    let mut store = read_all()?;
    let fid = if target.dir { fid_of(&target.full) } else { String::new() };
    if let Some(same) = store.shares.iter_mut().find(|x| x.drive == drive && x.rel == rel && x.email == email) {
        same.role = role;
        if may.is_some() {
            same.may = may;
        }
        if !target.dir {
            same.may = None;
        }
        same.fid = Some(fid).filter(|f| !f.is_empty());
        same.file = if target.dir { None } else { Some(true) };
        same.last_seen = js::now();
        let same = same.clone();
        write_all(&store)?;
        return Ok(same);
    }
    let share = ShareRecord {
        id: new_id("s"),
        drive,
        rel,
        email,
        role,
        may: may.filter(|m| !m.is_empty()),
        created: js::now(),
        last_seen: js::now(),
        fid: Some(fid).filter(|f| !f.is_empty()),
        file: if target.dir { None } else { Some(true) },
    };
    store.shares.push(share.clone());
    write_all(&store)?;
    Ok(share)
}

/// Changes what a share's guest may do: its role ("view" looks, "upload" also adds files) and what else (`may`), each
/// left as it is when not given (None). The share it changed, or None when there's no share with that id; an error for
/// a role or a power that isn't one.
pub fn set_share_access(id: &str, role: Option<&Value>, may: &Value) -> Res<Option<ShareRecord>> {
    let role = match role {
        None => None,
        Some(r) if r == "view" => Some(ShareRole::View),
        Some(r) if r == "upload" => Some(ShareRole::Upload),
        Some(_) => return Err(fail!(400; "A share lets its guest look (\"view\") or add files (\"upload\").")),
    };
    let may = powers_asked(may)?;
    if role.is_none() && may.is_none() {
        return Err(fail!(400; "Say what they may do."));
    }
    let mut store = read_all()?;
    let Some(share) = store.shares.iter_mut().find(|x| x.id == id) else { return Ok(None) };
    // (A share of a file is a look at that file, as create_share keeps it.)
    if (role == Some(ShareRole::Upload) || may.as_ref().is_some_and(|m| !m.is_empty())) && !share_target(share)?.dir {
        return Err(file_only());
    }
    if let Some(r) = role {
        share.role = r;
    }
    if let Some(m) = may {
        share.may = if m.is_empty() { None } else { Some(m) };
    }
    let share = share.clone();
    write_all(&store)?;
    Ok(Some(share))
}
/// The same for its role alone (a missing one is null: refused).
pub fn set_share_role(id: &str, role: &Value) -> Res<Option<ShareRecord>> {
    set_share_access(id, Some(role), &Value::Null)
}

/// Takes a share away: its guest fails on their next request and its unused links are void. An address nothing is
/// shared with any more is signed out everywhere, so sharing with it again later starts with a new invite.
pub fn remove_share(id: &str) -> Res<bool> {
    let mut store = read_all()?;
    let Some(gone) = store.shares.iter().find(|x| x.id == id).cloned() else { return Ok(false) };
    store.shares.retain(|x| x.id != id);
    write_all(&store)?;
    drop_invites(Some(id));
    drop_links(Which::Share(id)); // (Its links for apps open nothing any more: they go.)
    if !store.shares.iter().any(|x| x.email == gone.email) {
        drop_sessions(Some(&gone.email));
        drop_links(Which::Email(&gone.email));
    }
    Ok(true)
}
/// Takes everything away: every share, override, unused link and session (Settings → Sharing → Stop sharing).
pub fn remove_all_shares() -> Res {
    write_all(&Store::default())?;
    drop_invites(None);
    drop_sessions(None);
    drop_links(Which::All);
    Ok(())
}

/// The owner renamed or moved something in Drive: its shares and overrides, and those under it, go along.
pub fn follow_move(drive: &str, from: &str, to: &str) {
    let seg = |s: &str| segments(&Value::from(s)).map(|x| x.join("/"));
    let (Ok(a), Ok(b)) = (seg(from).map(|s| fold(&s)), seg(to)) else { return };
    if a.is_empty() || b.is_empty() {
        return;
    }
    // (The file has been moved by now: what can't be noted here doesn't undo that. A closed folder stays closed by its
    // number.)
    let mut store = match read_all() {
        Ok(s) => s,
        Err(e) => return eprintln!("[share] {}", e.message),
    };
    let were: Vec<WasShare> = store
        .shares
        .iter()
        .map(|s| WasShare { id: s.id.clone(), drive: s.drive.clone(), rel: s.rel.clone() })
        .collect();
    let mut changed = false;
    let mut follow = |d: &str, r: &mut String| {
        if d != drive {
            return;
        }
        let Ok(rel) = seg(r) else { return };
        let f = fold(&rel);
        if f != a && !f.starts_with(&format!("{a}/")) {
            return;
        }
        *r = format!("{b}{}", js::from(&rel, js::len(&a) as isize));
        changed = true;
    };
    for x in store.shares.iter_mut() {
        follow(&x.drive, &mut x.rel);
    }
    for x in store.overrides.iter_mut() {
        follow(&x.drive, &mut x.rel);
    }
    if changed && let Err(e) = write_all(&store) {
        eprintln!("[share] {}", e.message);
    }
    // (Links for apps go along too.)
    if let Err(e) = follow_links(drive, from, to, &were) {
        eprintln!("[share] {}", e.message);
    }
}

thread_local! {
    static LAST_SEEN_WRITE: Cell<i64> = const { Cell::new(0) };
}
/// When a guest last came (kept at most once a minute, like the paired phones in remote/).
pub fn touch_share(id: &str) -> Res {
    if js::now() - LAST_SEEN_WRITE.get() < 60_000 {
        return Ok(());
    }
    LAST_SEEN_WRITE.set(js::now());
    let mut store = read_all()?;
    if let Some(share) = store.shares.iter_mut().find(|x| x.id == id) {
        share.last_seen = js::now();
        write_all(&store)?;
    }
    Ok(())
}
