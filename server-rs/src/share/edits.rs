// What a guest may change in a folder shared with them, when the share (or an override) grants it: delete (into the
// drive's trash, which no guest sees), rename, move inside the share, and make folders (shared::drive_share's
// GuestPower). Asked through the desk (desk/), so it all runs in Archmarshal's own process; the front that answers
// the internet writes nothing.
//
// Every path goes through access.rs's place_in, as everywhere else. And:
//   - the power is checked at each thing changed, at the folder it lies in (a right on a folder is one on what's in it,
//     not on the folder itself), and for a folder at everything in it (access.rs's may_whole), so nothing kept from the
//     guest goes along with it;
//   - the share's own folder is never deleted, renamed or moved, nor one that is a drive of the owner's or holds one;
//   - nothing in a dot folder or node_modules is changed (upload_names.rs's refused_folder), and a new name goes through
//     the same rules an upload's does (no renaming a .txt to a .exe);
//   - moving gives no right: not into a folder where they may delete or rename, from one where they may not;
//   - nothing ever takes the place of what's there: a taken name is refused, checked atomically for files;
//   - one change at a time for all guests together, and a limit per guest. Who asks is looked up anew when their turn
//     comes: what was taken away while they waited is gone.
use super::access::{Guest, Place, WHOLE_MAX, folder_in, guest_now, may_do};
use super::edit_steps::*;
use super::limits::{count, take};
use super::state::sharing_state;
use super::store::follow_move;
use super::upload_names::refused_folder;
use super::uploads::count_folder;
use crate::base::task::Line;
use crate::base::*;
use crate::drive::{NewEvent, record_activity, record_all, segments, trash};
use crate::shared::drive_share::*;

/// At most this many things at once.
pub const EDIT_ITEMS_MAX: usize = 200;
/// Changes a guest may make in a minute.
pub const EDITS_PER_MINUTE: usize = 120;

thread_local! {
    /// One change at a time (a check and what it checked can't be told apart by another change in between).
    static LINE: Line = Line::default();
}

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

fn list(x: &Value) -> Res<Vec<String>> {
    let Some(a) = x.as_array().filter(|a| !a.is_empty()) else { return Err(no(400, "Say what.")) };
    if a.len() > EDIT_ITEMS_MAX {
        return Err(no(400, &format!("At most {EDIT_ITEMS_MAX} at once.")));
    }
    Ok(a.iter().map(js::text).collect())
}
fn rel_of(x: &Value) -> Res<String> {
    Ok(segments(x)?.join("/"))
}
fn event(drive: &str, rel: &str, who: &str, what: &str, detail: Option<&str>) -> NewEvent {
    NewEvent {
        drive: drive.into(),
        rel: rel.into(),
        who: Some(who.into()),
        what: what.into(),
        detail: detail.map(Into::into),
    }
}

/// One change at a time, for guests' changes and new versions of files alike.
pub async fn in_line<T>(work: impl Future<Output = T>) -> T {
    let line = LINE.with(Line::clone);
    line.run(work).await
}

/// The guest's change, as the desk hands it over (`route`: /delete, /rename, /move, /mkdir; `body`: what they sent).
pub async fn guest_edit(asking: &Guest, share: &ShareRecord, route: &str, body: &Value) -> Res<Value> {
    let email = asking.email.clone();
    edit_asked(asking, share, route)?;
    if !take(&format!("edit:{email}"), EDITS_PER_MINUTE, 60_000) {
        return Err(no(429, "That's a lot of changes at once. Wait a minute."));
    }
    in_line(change(&email, &share.id, route, body)).await
}

async fn change(email: &str, share_id: &str, route: &str, body: &Value) -> Res<Value> {
    let who = format!("guest:{email}");
    if sharing_state().paused {
        return Err(no(503, "Sharing is paused right now."));
    }
    let g = guest_now(email)?;
    let Some(s) = g.shares.iter().find(|x| x.id == share_id).cloned() else {
        return Err(no(404, "That isn't shared with you."));
    };
    match route {
        "/delete" => {
            let items = list(&body["items"])?;
            let mut all: Vec<Place> = vec![];
            let mut budget = WHOLE_MAX;
            for rel in &items {
                all.push(thing(&g, &s, GuestPower::Delete, rel, &mut budget).await?.0); // (All checked before anything goes.)
            }
            // (The same thing twice, or a thing and what's in it: once, the outermost — not half done and then an error.)
            let keys: Vec<String> = all.iter().map(|x| fold(&x.at)).collect();
            let outer = all.iter().enumerate().filter(|(i, _)| {
                !keys
                    .iter()
                    .enumerate()
                    .any(|(j, k)| if *k == keys[*i] { j < *i } else { keys[*i].starts_with(&format!("{k}/")) })
            });
            let mut gone = vec![];
            let mut failed = None;
            for (_, at) in outer {
                if let Err(e) = trash(&at.root, std::slice::from_ref(&at.at)).await {
                    failed = Some(e);
                    break;
                }
                gone.push(event(&s.drive, &at.at, &who, "delete", None));
            }
            record_all(gone);
            if let Some(e) = failed {
                return Err(e);
            }
            Ok(json!({ "moved": items }))
        }
        "/rename" => {
            let dir_rel = rel_of(&body["dir"])?;
            let from = named(&body["from"])?;
            let to = named(&body["to"])?;
            let (src, dir) = thing(&g, &s, GuestPower::Rename, &join(&dir_rel, &from), &mut WHOLE_MAX.clone()).await?;
            let dest = spot(&g, &s, &dir_rel, &to, dir)?;
            put(&src.full, &dest.full, dir).await?;
            follow_move(&s.drive, &src.at, &dest.at);
            changed();
            record_activity(event(&s.drive, &dest.at, &who, "rename", Some(&from)));
            Ok(json!({ "name": to }))
        }
        "/move" => {
            let from_rel = rel_of(&body["from"])?;
            let items =
                list(&body["items"])?.iter().map(|x| named(&Value::from(x.as_str()))).collect::<Res<Vec<_>>>()?;
            let into = folder_in(&g, &s, &js::text(&body["to"]))?;
            if into.file.is_some() {
                return Err(no(400, "That isn't a folder."));
            }
            if refused_folder(&into.inside) {
                return Err(no(403, "Nothing can be moved into this folder."));
            }
            if !may_do(&g, GuestPower::Move, &s.drive, &into.root, &into.at) {
                return Err(no(403, refusal(GuestPower::Move)));
            }
            let mut plan: Vec<(Place, bool, Place, String)> = vec![];
            let mut budget = WHOLE_MAX;
            for name in &items {
                if plan.iter().any(|x| fold(&x.3) == fold(name)) {
                    continue; // (the same one twice: once)
                }
                let (src, dir) = thing(&g, &s, GuestPower::Move, &join(&from_rel, name), &mut budget).await?;
                let (a, b) = (fold(&src.at), fold(&into.at));
                if b == a || b.starts_with(&format!("{a}/")) {
                    return Err(no(400, &format!("\"{name}\" can't go into itself.")));
                }
                if fold(&posix_dirname(&src.at)) == b || (b.is_empty() && !src.at.contains('/')) {
                    return Err(no(400, &format!("\"{name}\" is already in that folder.")));
                }
                // (Moving gives no right: what they may not delete or rename where it is, they may not where it goes.)
                let more = [GuestPower::Delete, GuestPower::Rename].into_iter().any(|p| {
                    may_do(&g, p, &s.drive, &into.root, &into.at)
                        && !(may_do(&g, p, &s.drive, &src.root, &src.at)
                            && may_do(&g, p, &s.drive, &src.root, &above(&src.at)))
                });
                if more {
                    return Err(no(
                        403,
                        &format!(
                            "\"{name}\" can't be moved there: you may do more in that folder than where it is now."
                        ),
                    ));
                }
                let dest = spot(&g, &s, &into.rel, name, dir)?;
                plan.push((src, dir, dest, name.clone()));
            }
            let mut went = vec![];
            let mut failed = None;
            for (src, dir, dest, _) in &plan {
                if let Err(e) = put(&src.full, &dest.full, *dir).await {
                    failed = Some(e);
                    break;
                }
                went.push(event(&s.drive, &dest.at, &who, "move", Some(&from_rel)));
                follow_move(&s.drive, &src.at, &dest.at);
            }
            record_all(went);
            changed();
            if let Some(e) = failed {
                return Err(e);
            }
            Ok(json!({ "moved": items }))
        }
        "/mkdir" => {
            let dir_rel = rel_of(&body["dir"])?;
            let name = named(&body["name"])?;
            let parent = folder_in(&g, &s, &dir_rel)?;
            if parent.file.is_some() {
                return Err(no(400, "That isn't a folder."));
            }
            if refused_folder(&parent.inside) {
                return Err(no(403, "Folders can't be made in this folder."));
            }
            if !may_do(&g, GuestPower::Mkdir, &s.drive, &parent.root, &parent.at) {
                return Err(no(403, refusal(GuestPower::Mkdir)));
            }
            let at = spot(&g, &s, &dir_rel, &name, true)?;
            count_folder(email)?;
            match std::fs::create_dir(&at.full) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    return Err(no(409, &format!("There already is a \"{name}\" there.")));
                }
                Err(e) => return Err(e.into()),
            }
            record_activity(event(&s.drive, &at.at, &who, "mkdir", None));
            Ok(json!({ "name": name }))
        }
        _ => Err(no(403, "Guests can't change the folder.")),
    }
}
/// path.posix.dirname
fn posix_dirname(p: &str) -> String {
    match p.rfind('/') {
        Some(0) => "/".into(),
        Some(i) => p[..i].to_string(),
        None => ".".into(),
    }
}
