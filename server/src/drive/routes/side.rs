// The sidebar's description, activity and "opened" (notes.rs, activity.rs), behind the same check as the rest of Drive.
use super::{Ctx, ok, text_or};
use crate::base::*;
use crate::drive::activity::{NewEvent, activity_for, last_opened, record_activity};
use crate::drive::notes::{NOTE_MAX, note_json, set_note};
use crate::drive::remote_of;
use crate::drive::safe::{segments, segments_of};
use crate::drive::store::drive_of;

fn event(drive: &str, rel: String, what: &str) -> NewEvent {
    NewEvent { drive: drive.into(), rel, what: what.into(), ..NewEvent::default() }
}

/// Notes and activity. None when the request isn't one of these.
pub async fn routes(c: &Ctx<'_>) -> Res<Option<Reply>> {
    let r = match (c.m, c.route) {
        ("GET", "/notes") => {
            let d = c.drive()?;
            ok(&note_json(&d.id, &segments_of(&c.req.q("rel"))?.join("/")))?
        }
        ("PUT", "/notes") => {
            let b = c.req.json().await?;
            let d = drive_of(&text_or(&b["drive"]))?;
            let rel = segments(&b["rel"])?.join("/");
            let Some(text) = b["text"].as_str() else { return Err(fail!(400; "A description is text.")) };
            if js::len(text) > NOTE_MAX {
                let most = js::grouped(NOTE_MAX as f64);
                return Err(fail!(400; "That description is too long ({most} characters at most)."));
            }
            let note = set_note(&d.id, &rel, text)?;
            record_activity(event(&d.id, rel, "desc"));
            ok(&json!({ "ok": true, "updated": note.updated }))?
        }
        ("GET", "/activity") => {
            let d = c.drive()?;
            let rel = segments_of(&c.req.q("rel"))?.join("/");
            let events = activity_for(&d.id, &rel, c.req.q("subtree") == "1");
            ok(&json!({ "events": events, "lastOpened": last_opened(&d.id, &rel) }))?
        }
        ("POST", "/opened") => {
            let b = c.req.json().await?;
            // (Nothing is kept here of what's opened in a drive somebody shares.)
            if remote_of(&text_or(&b["drive"])).is_none() {
                let d = drive_of(&text_or(&b["drive"]))?;
                record_activity(event(&d.id, segments(&b["rel"])?.join("/"), "open"));
            }
            ok(&json!({ "ok": true }))?
        }
        _ => None,
    };
    Ok(r)
}
