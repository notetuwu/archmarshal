// The description of one file or folder (the Drive sidebar's Details tab), kept in data/drive-notes.json as
// { "<drive>|<rel>": { text, updated } }. One note per drive and path inside it; saving replaces the text. The path is
// checked by the caller (routes/, through safe.rs), so a note can never name a path outside its drive. Saving a
// description also leaves an event in the activity list (activity.rs).
use crate::base::*;
use crate::store;

/// What a description may be at most (the route refuses more).
pub const NOTE_MAX: usize = 2000;

#[derive(Clone, Debug, Default)]
pub struct Note {
    pub text: String,
    pub updated: i64,
}

pub(super) fn read_all(name: &str) -> Map<String, Value> {
    let v: Option<Value> = std::fs::read(store::data().join(name)).ok().and_then(|b| serde_json::from_slice(&b).ok());
    match v {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}
pub(super) fn write(name: &str, all: &Map<String, Value>) -> Res {
    std::fs::create_dir_all(store::data())?;
    std::fs::write(store::data().join(name), js::json2(all))?;
    Ok(())
}
pub(super) fn key(drive: &str, rel: &str) -> String {
    format!("{drive}|{rel}")
}

const NOTES: &str = "drive-notes.json";
/// One item's description: its text and when it was last saved ("" and 0 when there is none).
pub fn get_note(drive: &str, rel: &str) -> Note {
    let all = read_all(NOTES);
    match all.get(&key(drive, rel)) {
        Some(n) if js::truthy(n) => Note { text: js::text(&n["text"]), updated: js::number(&n["updated"]) as i64 },
        _ => Note::default(),
    }
}
/// The note as the file has it, for the answer (what isn't there: "" and 0).
pub fn note_json(drive: &str, rel: &str) -> Value {
    match read_all(NOTES).get(&key(drive, rel)) {
        Some(n) if js::truthy(n) => n.clone(),
        _ => json!({ "text": "", "updated": 0 }),
    }
}
/// Saves one item's description and answers with when it was saved.
pub fn set_note(drive: &str, rel: &str, text: &str) -> Res<Note> {
    let mut all = read_all(NOTES);
    let note = Note { text: text.into(), updated: js::now() };
    all.insert(key(drive, rel), json!({ "text": text, "updated": note.updated }));
    write(NOTES, &all)?;
    Ok(note)
}
