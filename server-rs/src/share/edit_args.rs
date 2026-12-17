// What a guest's change asks, read and checked before it's made (edits.rs): whether they may ask it at all, the things
// named, and what's written down of it.
use super::access::Guest;
use super::edit_steps::*;
use super::edits::{EDIT_ITEMS_MAX, EDITS_PER_MINUTE};
use super::limits::count;
use crate::base::*;
use crate::drive::{NewEvent, segments};
use crate::shared::drive_share::*;

/// Whether a guest may ask for this change at all, before what they'd send is read (the desk asks this first, and the
/// front reads the body only after): not over their limit, not in a file share, and granted it somewhere in this drive.
/// An error saying why not. Where exactly they may is guest_edit's to check.
pub fn edit_asked(g: &Guest, s: &ShareRecord, route: &str) -> Res<GuestPower> {
    if count(&format!("edit:{}", g.email), 60_000) >= EDITS_PER_MINUTE {
        return Err(no(429, "That's a lot of changes at once. Wait a minute."));
    }
    if s.file == Some(true) {
        return Err(no(403, "A shared file can only be looked at."));
    }
    // (A guest granted this nowhere is refused as every guest was before powers.)
    let power = match route {
        "/delete" => GuestPower::Delete,
        "/rename" => GuestPower::Rename,
        "/move" => GuestPower::Move,
        "/mkdir" => GuestPower::Mkdir,
        _ => return Err(no(403, "Guests can't change the folder.")),
    };
    let has = |m: &Option<Vec<GuestPower>>| m.as_ref().is_some_and(|m| m.contains(&power));
    if !(g.shares.iter().any(|x| x.drive == s.drive && has(&x.may)) || g.overrides.iter().any(|x| has(&x.may))) {
        return Err(no(403, refusal(power)));
    }
    Ok(power)
}

pub(super) fn list(x: &Value) -> Res<Vec<String>> {
    let Some(a) = x.as_array().filter(|a| !a.is_empty()) else { return Err(no(400, "Say what.")) };
    if a.len() > EDIT_ITEMS_MAX {
        return Err(no(400, &format!("At most {EDIT_ITEMS_MAX} at once.")));
    }
    Ok(a.iter().map(js::text).collect())
}
pub(super) fn rel_of(x: &Value) -> Res<String> {
    Ok(segments(x)?.join("/"))
}
pub(super) fn event(drive: &str, rel: &str, who: &str, what: &str, detail: Option<&str>) -> NewEvent {
    NewEvent {
        drive: drive.into(),
        rel: rel.into(),
        who: Some(who.into()),
        what: what.into(),
        detail: detail.map(Into::into),
    }
}

/// path.posix.dirname
pub(super) fn posix_dirname(p: &str) -> String {
    match p.rfind('/') {
        Some(0) => "/".into(),
        Some(i) => p[..i].to_string(),
        None => ".".into(),
    }
}
