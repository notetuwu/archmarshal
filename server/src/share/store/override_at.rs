// Which override holds for one address at a path: the one set there, or the nearest above it, a closed folder
// closing everything in it.
use super::file::{fold, real};
use super::ids::{Id, Seen, id_of, is_on, new_seen, place_of};
use crate::base::*;
use crate::drive::segments;
use crate::shared::drive_share::*;
use std::path::{Path, PathBuf};

/// Whether an override gives anything beyond looking (an upload, or one of the powers).
pub fn grants(o: &OverrideRecord) -> bool {
    o.role == OverrideRole::Upload || (o.role != OverrideRole::None && o.may.as_ref().is_some_and(|m| !m.is_empty()))
}
/// How much an override gives: of two set on the same thing, the one that gives less holds.
fn strict(o: &OverrideRecord) -> usize {
    if o.role == OverrideRole::None {
        return 0;
    }
    1 + usize::from(o.role == OverrideRole::Upload) + o.may.as_ref().map_or(0, Vec::len)
}
fn joined_fold(rel: &str) -> Option<String> {
    segments(&Value::from(rel)).ok().map(|s| fold(&s.join("/")))
}
/// The override one address has at a path of a drive: the one set exactly there, or — when none is — the deepest of
/// those above it (an override on a folder holds for the whole folder under it). But a folder that's closed ("none")
/// closes everything in it, whatever is set further down. None when there's none: the shares' union answers. One folder
/// can be in two drives (a disk, and a folder of it added as well): what was set through the other one holds too, also
/// on a folder above this drive, but only to take away (what grants — an upload, a power — is for its own drive).
/// `root` is the drive's folder and `at` the path in it, spelled as on the disk (canonical_rel).
/// `seen` keeps what's been looked up between calls of one request (always with the same overrides).
pub fn override_at(
    ovs: &[OverrideRecord],
    drive: &str,
    root: &str,
    at: &str,
    seen: Option<&Seen>,
) -> Option<OverrideRecord> {
    let own;
    let seen = match seen {
        Some(s) => s,
        None => {
            own = new_seen();
            &own
        }
    };
    let mine: Vec<&OverrideRecord> = ovs.iter().filter(|o| o.drive == drive || !grants(o)).collect();
    if mine.is_empty() {
        return None;
    }
    let parts: Vec<&str> = at.split('/').filter(|p| !p.is_empty()).collect();
    let strictest = |full: &str, here: Option<&str>| -> Option<OverrideRecord> {
        let key = format!("{drive}|{}|{full}", here.unwrap_or("null"));
        if let Some(had) = seen.at.borrow().get(&key) {
            return had.clone();
        }
        let id = seen.ids.borrow().get(full).cloned();
        let id = id.unwrap_or_else(|| {
            let id = if full.is_empty() { Id::default() } else { id_of(full) };
            seen.ids.borrow_mut().insert(full.to_string(), id.clone());
            id
        });
        let n = &id.fid;
        let mut hits: Vec<&&OverrideRecord> = mine
            .iter()
            .filter(|o| {
                if is_on(o, full, &id, Some(seen)) {
                    return true;
                }
                if o.drive != drive {
                    return !full.is_empty() && place_of(o, Some(seen)) == fold(full);
                }
                let Some(here) = here else { return false };
                if joined_fold(&o.rel).as_deref() != Some(here) {
                    return false;
                }
                // (By its name alone, another folder never gets more than the share gives: only its closing holds.)
                !grants(o) || o.fid.is_none() || n.is_empty()
            })
            .collect();
        hits.sort_by_key(|o| strict(o));
        let hit = hits.first().map(|o| (**o).clone());
        seen.at.borrow_mut().insert(key, hit.clone());
        hit
    };
    let known = seen.tops.borrow().get(root).cloned();
    let top = known.unwrap_or_else(|| {
        let t = if root.is_empty() { String::new() } else { real(root).unwrap_or_default() };
        seen.tops.borrow_mut().insert(root.to_string(), t.clone());
        t
    });
    let mut nearest: Option<OverrideRecord> = None;
    let closes = mine.iter().any(|o| o.role == OverrideRole::None);
    for i in (0..=parts.len()).rev() {
        let full = if top.is_empty() {
            String::new()
        } else {
            let mut p = PathBuf::from(&top);
            p.extend(&parts[..i]);
            files::text(files::resolve(&p))
        };
        let hit = strictest(&full, Some(&fold(&parts[..i].join("/"))));
        if nearest.is_none() {
            nearest = hit.clone();
        }
        if nearest.is_some() && (!closes || hit.as_ref().is_some_and(|h| h.role == OverrideRole::None)) {
            return hit.or(nearest);
        }
    }
    let mut d = PathBuf::from(&top);
    while !top.is_empty() {
        let Some(up) = d.parent().map(Path::to_path_buf) else { break };
        d = up;
        let hit = strictest(&files::text(&d), None);
        if nearest.is_none() {
            nearest = hit.clone();
        }
        if nearest.is_some() && (!closes || hit.as_ref().is_some_and(|h| h.role == OverrideRole::None)) {
            return hit.or(nearest);
        }
        if d.parent().is_none() {
            break;
        }
    }
    nearest
}

/// The closed folder above a path (not the path's own), for one address; None when there's none.
pub fn closed_above(ovs: &[OverrideRecord], drive: &str, root: &str, at: &str) -> Option<OverrideRecord> {
    let parts: Vec<&str> = at.split('/').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return None;
    }
    let o = override_at(ovs, drive, root, &parts[..parts.len() - 1].join("/"), None)?;
    (o.role == OverrideRole::None).then_some(o)
}
