// What the model is asked for a project's rooms, and its answer read.
use crate::ai::{Ask, ask_model, find_model};
use crate::base::{Res, Signal, Value, js};
use crate::shared::office::{OfficeRoom, ROOM_COLOURS, ROOM_KINDS, office_of};
use crate::shared::projects::Project;
use crate::shared::types::{ModelMessage, ModelRole};
use crate::store::chat_info;
use std::fs;
use std::path::Path;

fn system() -> String {
    let kinds: Vec<&str> = ROOM_KINDS.iter().map(|k| k.as_str()).collect();
    let colours: Vec<&str> = ROOM_COLOURS.iter().map(|c| c.as_str()).collect();
    format!(
        r#"You divide a project's office into departments. The project's chats are its employees; each sits in the room its work belongs to. You are shown the project's name, its folders and the titles of its chats.

Name departments after what THIS project is made of, as the people working on it would call its parts. Never add a department because companies usually have one: each must be borne out by the folders or by several chats. A small project, or one whose chats are all about the same thing, needs no departments: answer with an empty list. Otherwise 2 to 6, none overlapping.

Answer with JSON only, no code fence, no words before or after it, exactly this form:
{{"rooms":[{{"name":"Checkout","kind":"code","colour":"green","words":["checkout","cart","payment"]}}]}}
"name": one or two short words, at most 16 characters, in the language of the chats' titles. "kind": what the room looks like, the nearest of: {}. "colour": a different one for each, of: {}. "words": 6 to 15 lowercase words that titles of chats for this room contain, or are likely to; a word belongs to one room only, and words that could be about anything ("fix", "add", "new") to none."#,
        kinds.join(", "),
        colours.join(", ")
    )
}

/// The names of a folder's folders, and of those in them (only names: no file is read).
fn folders_in(root: &str) -> Vec<String> {
    let dirs = |at: &Path| -> Vec<String> {
        let Ok(dir) = fs::read_dir(at) else { return Vec::new() };
        dir.flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| {
                !re!(r"^(\.|node_modules$|dist$|build$|out$|target$|vendor$|coverage$|__pycache__$|venv$)").is_match(n)
            })
            .collect()
    };
    let mut out = Vec::new();
    for d in dirs(Path::new(root)).into_iter().take(30) {
        let inner = dirs(&Path::new(root).join(&d));
        out.push(d.clone());
        out.extend(inner.into_iter().take(12).map(|x| format!("{d}/{x}")));
    }
    out.truncate(120);
    out
}

/// The rooms in a model's answer, or None when there's no such answer in it.
pub fn rooms_in(answer: &str) -> Option<Vec<OfficeRoom>> {
    let (from, to) = (answer.find('{')?, answer.rfind('}')?);
    let b: Value = serde_json::from_str(answer.get(from..=to)?).ok()?;
    b.get("rooms").is_some_and(Value::is_array).then(|| office_of(&b, &[]).rooms)
}

/// POST /api/projects/:id/office/suggest {model} → {rooms}; a refusal carries its status.
pub async fn suggest_rooms(p: &Project, model: &str) -> Res<Vec<OfficeRoom>> {
    let Some(found) = find_model(model) else {
        return Err(fail!(400; "Pick a model first: the one the project's chats start with suggests the rooms."));
    };
    let titles: Vec<String> = p
        .chats
        .iter()
        .take(80)
        .filter_map(|id| chat_info(id).map(|c| js::cut(&re!(r"\s+").replace_all(&c.title, " "), 100).to_string()))
        .filter(|t| !t.is_empty())
        .collect();
    let folders = folders_in(&p.folder);
    let folders = if folders.is_empty() { "(none)".to_string() } else { folders.join("\n") };
    let chats: Vec<String> = titles.iter().map(|x| format!("- {x}")).collect();
    let chats = if chats.is_empty() { "(none yet)".to_string() } else { chats.join("\n") };
    let messages = vec![
        ModelMessage { role: ModelRole::System, content: system(), ..ModelMessage::default() },
        ModelMessage {
            role: ModelRole::User,
            content: format!("The project: {}\n\nIts folders:\n{folders}\n\nIts chats:\n{chats}", p.name),
            ..ModelMessage::default()
        },
    ];
    let answer = ask_model(Ask::plain(found.provider, &found.model, messages, Signal::timeout(150_000))).await?;
    rooms_in(&answer.text)
        .ok_or_else(|| fail!(502; "The model's answer wasn't a list of rooms. Try again, or pick another model."))
}
