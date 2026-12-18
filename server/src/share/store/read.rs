// The shares and overrides as the rest of the server reads them: fresh from the file, with folders made before
// they had a number given theirs.
use super::file::{Store, clean_email, drive_root, read_all, write_all};
use super::ids::{fid_of, follow_saved};
use super::target::target_of;
use crate::base::*;
use crate::shared::drive_share::*;

pub fn list_shares() -> Res<Vec<ShareRecord>> {
    Ok(numbered(read_all()?, false)?.shares)
}
pub fn share_of(id: &str) -> Res<Option<ShareRecord>> {
    Ok(list_shares()?.into_iter().find(|x| x.id == id))
}
pub fn shares_with_email(email: &Value) -> Res<Vec<ShareRecord>> {
    let e = clean_email(email);
    Ok(list_shares()?.into_iter().filter(|x| x.email == e).collect())
}

/// Gives overrides and shares of folders made before they had a number theirs, while their path still leads there.
/// With `follow`, files programs saved anew are followed as well (a look at every one: not for each guest request).
fn numbered(mut store: Store, follow: bool) -> Res<Store> {
    let mut changed = false;
    for o in store.overrides.iter_mut() {
        if (follow || o.fid.is_none()) && follow_saved(o) {
            changed = true;
        }
        if o.fid.is_some() {
            continue;
        }
        let fid = drive_root(&o.drive).and_then(|r| crate::drive::resolve(&r, &o.rel)).map(|f| fid_of(&f));
        if let Some(fid) = fid.ok().filter(|f| !f.is_empty()) {
            o.fid = Some(fid);
            changed = true;
        }
    }
    for s in store.shares.iter_mut() {
        if s.fid.is_some() || s.file.is_some() {
            continue;
        }
        let Ok(t) = target_of(&s.drive, &s.rel) else { continue };
        let fid = if t.dir { fid_of(&t.full) } else { String::new() };
        if !fid.is_empty() {
            s.fid = Some(fid);
            changed = true;
        } else if !t.dir {
            s.file = Some(true);
            changed = true;
        }
    }
    if changed {
        write_all(&store)?;
    }
    Ok(store)
}

/// Every override, as the shares' own list answers them, files saved anew followed (the share server asks every few
/// seconds, server.rs).
pub fn list_overrides() -> Res<Vec<OverrideRecord>> {
    Ok(numbered(read_all()?, true)?.overrides)
}

/// The overrides one address has (read fresh, like the shares: an override taken away is gone on the next request).
pub fn overrides_of(email: &Value) -> Res<Vec<OverrideRecord>> {
    let e = clean_email(email);
    Ok(numbered(read_all()?, false)?.overrides.into_iter().filter(|x| x.email == e).collect())
}
