// What happened to a file or folder (the Drive sidebar's Activity tab), kept in data/drive-activity.json as an
// append-only list of DriveActivityEvent (shared/drive.rs): only ever added, never changed; the oldest go past 20,000.
// The owner's routes (routes/), the share server's guest uploads and the sharing routes record here; the page reads one
// item's events back through GET /api/drive/activity, newest first and capped. Recording never breaks the action it
// follows: a bad path or a full disk skips the event.
use super::safe::segments_of;
use crate::base::*;
use crate::shared::drive::DriveActivityEvent;
use crate::store;

fn file() -> std::path::PathBuf {
    store::data().join("drive-activity.json")
}
/// How many events one item's list answers with at most (the newest that many).
pub const ACTIVITY_CAP: usize = 200;
/// Events kept in all: past it the oldest go (the whole list is read and written for each one).
const KEEP: usize = 20_000;
/// What guests did, and programs with a link for apps, kept among them: past it theirs go first, so no guest can push
/// out what the owner did.
const KEEP_GUESTS: usize = 10_000;

/// The events as the file has them (those that aren't one are left out).
fn read_all() -> Vec<Value> {
    let list: Option<Value> = std::fs::read(file()).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let Some(Value::Array(list)) = list else { return vec![] };
    list.into_iter()
        .filter(|e| e["at"].is_number() && e["drive"].is_string() && e["rel"].is_string() && e["what"].is_string())
        .collect()
}
fn event(v: &Value) -> Option<DriveActivityEvent> {
    Some(DriveActivityEvent {
        at: v["at"].as_f64()? as i64,
        drive: v["drive"].as_str()?.into(),
        rel: v["rel"].as_str()?.into(),
        who: v["who"].as_str().unwrap_or("").into(),
        what: serde_json::from_value(v["what"].clone()).ok()?,
        detail: v["detail"].as_str().unwrap_or("").into(),
    })
}

/// The path a thing ends at under `rel` with `name` appended ("" for a drive's top).
pub fn under(rel: &str, name: &str) -> String {
    if rel.is_empty() { name.into() } else { format!("{rel}/{name}") }
}

/// One event to add: `who` None is "me" (the person's own doing; a guest's upload says "guest:<email>").
#[derive(Clone, Debug, Default)]
pub struct NewEvent {
    pub drive: String,
    pub rel: String,
    pub who: Option<String>,
    pub what: String,
    pub detail: Option<String>,
}
/// Adds one event. Never fails: an event that can't be kept (a path that isn't plain, a data folder that won't take
/// it) is skipped, so a rename or an upload is never refused because its trace could not be written.
pub fn record_activity(ev: NewEvent) {
    record_all(vec![ev]);
}
/// The same for many at once: the list is read and written once for all of them. (Once for each, a guest moving 200
/// files to and fro kept the whole program busy.)
pub fn record_all(evs: Vec<NewEvent>) {
    let events: Vec<Value> = evs
        .into_iter()
        .filter_map(|ev| {
            let rel = segments_of(&ev.rel).ok()?.join("/");
            Some(json!({
                "at": js::now(),
                "drive": ev.drive,
                "rel": rel,
                "who": ev.who.filter(|w| !w.is_empty()).unwrap_or_else(|| "me".into()),
                "what": ev.what,
                "detail": js::cut(&ev.detail.unwrap_or_default(), 300),
            }))
        })
        .collect();
    if events.is_empty() {
        return;
    }
    let mut list = read_all();
    list.extend(events);
    let guests = |e: &Value| re!(r"^(guest|app):").is_match(e["who"].as_str().unwrap_or(""));
    let mut over = list.iter().filter(|e| guests(e)).count() as i64 - KEEP_GUESTS as i64;
    if over > 0 {
        list.retain(|e| {
            if guests(e) && over > 0 {
                over -= 1;
                false
            } else {
                true
            }
        });
    }
    let from = list.len().saturating_sub(KEEP);
    // (The event is skipped when it can't be written; the action stands.)
    let _ = std::fs::create_dir_all(store::data()).and_then(|_| std::fs::write(file(), js::json(&&list[from..])));
}

/// One drive's events at `rel` — or, with `subtree`, at everything under it (a folder's own history and its
/// children's) — newest first, at most ACTIVITY_CAP of them. (Events of the same millisecond — a burst of them — come
/// out the other way round from how they were made.)
pub fn activity_for(drive: &str, rel: &str, subtree: bool) -> Vec<DriveActivityEvent> {
    let Ok(r) = segments_of(rel).map(|s| s.join("/")) else { return vec![] };
    let below = if r.is_empty() { String::new() } else { format!("{r}/") };
    let mut out: Vec<DriveActivityEvent> = read_all()
        .iter()
        .filter_map(event)
        .filter(|e| e.drive == drive && (e.rel == r || (subtree && !below.is_empty() && e.rel.starts_with(&below))))
        .collect();
    out.reverse();
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out.truncate(ACTIVITY_CAP);
    out
}

/// When `rel` was last opened (the newest "open" event's time for exactly that path), or 0 when it never was.
pub fn last_opened(drive: &str, rel: &str) -> i64 {
    let Ok(r) = segments_of(rel).map(|s| s.join("/")) else { return 0 };
    read_all()
        .iter()
        .filter(|e| e["drive"] == drive && e["rel"] == r.as_str() && e["what"] == "open")
        .filter_map(|e| e["at"].as_f64())
        .fold(0.0, f64::max) as i64
}
