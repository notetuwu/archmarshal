// A project's office (its tab in the code view's side bar, src/projects/Office/): its chats as people at their
// desks. The chats the person started themselves are its board, at the top; the ones other chats started are the
// agents, below. Those share one open office (the page calls it the sweatshop), until the person divides it into rooms
// of their own: each with a name, a look (what hangs on its walls and stands in it), a colour, and the words that say
// which chats sit there. Kept with the project (Project.office); the rooms can be suggested by a model (server/office).
use crate::base::js;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

str_enum! {
    /// What a room looks like: its wall, its furniture, what's on its screens (src/projects/office-art/ draws them).
    pub enum RoomKind {
        General = "general", Code = "code", Design = "design", Writing = "writing", Data = "data", Test = "test",
        Server = "server", Mail = "mail", Maps = "maps", Sound = "sound",
    }
}
str_enum! {
    pub enum RoomColour {
        Green = "green", Violet = "violet", Blue = "blue", Amber = "amber", Rose = "rose", Teal = "teal",
        Lime = "lime", Slate = "slate",
    }
}
pub const ROOM_KINDS: &[RoomKind] = RoomKind::ALL;
pub const ROOM_COLOURS: &[RoomColour] = RoomColour::ALL;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct OfficeRoom {
    pub id: String,
    pub name: String,
    pub kind: RoomKind,
    pub colour: RoomColour,
    /// A chat whose title has one of these sits here ("wallpaper", "css", "left bar").
    pub words: Vec<String>,
}
str_enum! {
    pub enum OfficeStyle { Neon = "neon" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct OpenLook {
    pub kind: RoomKind,
    pub colour: RoomColour,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ProjectOffice {
    /// How it's drawn: "neon", with the glow (office-art.ts). Unset: pixel art (office-pixel.ts).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub style: Option<OfficeStyle>,
    /// The person's rooms. None: one open office for everyone.
    pub rooms: Vec<OfficeRoom>,
    /// The look of the open office (everyone no room is for).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub open: Option<OpenLook>,
    /// Chats the person gave a room themselves, by chat ("": the open office), whatever their titles say.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub seats: Option<IndexMap<String, String>>,
}

pub const MAX_ROOMS: usize = 8;
fn text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(&js::one_line(s), max).to_string(),
        _ => String::new(),
    }
}
fn one<T: Copy>(parse: fn(&str) -> Option<T>, v: Option<&Value>, or: T) -> T {
    v.and_then(Value::as_str).and_then(parse).unwrap_or(or)
}

/// An office as it may be kept, from whatever was sent (the page, a model's answer): unknown looks become plain
/// ones, rooms without a name are left out, and so are seats in rooms that aren't there or of chats that aren't.
pub fn office_of(b: &Value, chats: &[String]) -> ProjectOffice {
    let mut rooms: Vec<OfficeRoom> = Vec::new();
    let mut ids = HashSet::new();
    let given = b.get("rooms").and_then(Value::as_array).map_or(&[][..], |a| &a[..a.len().min(MAX_ROOMS)]);
    for r in given {
        let name = text(r.get("name"), 24);
        if name.is_empty() {
            continue;
        }
        let raw = js::text(r.get("id").unwrap_or(&Value::Null));
        let mut id = if re!(r"^[\w-]{1,24}$").is_match(&raw) { raw } else { format!("r{}", rooms.len() + 1) };
        let mut n = 2;
        while ids.contains(&id) {
            id = format!("r{}", rooms.len() + n);
            n += 1;
        }
        ids.insert(id.clone());
        let mut words: Vec<String> = Vec::new();
        for w in r.get("words").and_then(Value::as_array).into_iter().flatten() {
            let w = text(Some(w), 40).to_lowercase();
            if !w.is_empty() && !words.contains(&w) {
                words.push(w);
            }
        }
        words.truncate(30);
        let colour = ROOM_COLOURS[rooms.len() % ROOM_COLOURS.len()];
        rooms.push(OfficeRoom {
            id,
            name,
            kind: one(RoomKind::parse, r.get("kind"), RoomKind::General),
            colour: one(RoomColour::parse, r.get("colour"), colour),
            words,
        });
    }
    let mut seats = IndexMap::new();
    if let Some(m) = b.get("seats").and_then(Value::as_object) {
        for (c, r) in m {
            let room = js::text(r);
            if chats.contains(c) && (r.as_str() == Some("") || ids.contains(&room)) {
                seats.insert(c.clone(), room);
            }
        }
    }
    let open = b.get("open").filter(|o| o.is_object()).map(|o| OpenLook {
        kind: one(RoomKind::parse, o.get("kind"), RoomKind::General),
        colour: one(RoomColour::parse, o.get("colour"), RoomColour::Slate),
    });
    ProjectOffice {
        style: (b.get("style").and_then(Value::as_str) == Some("neon")).then_some(OfficeStyle::Neon),
        open,
        seats: (!rooms.is_empty() && !seats.is_empty()).then_some(seats),
        rooms,
    }
}

/// The words of a title, as letters and digits.
fn words_of(s: &str) -> Vec<String> {
    re!(r"[^\p{L}\p{N}]+").split(s).filter(|w| !w.is_empty()).map(String::from).collect()
}
/// The room a title belongs to: the one most of whose words it has (the first of equals), or "" for none. A word
/// of four letters or more also counts as the start of one ("test" in "tests").
pub fn room_for(title: &str, rooms: &[OfficeRoom]) -> String {
    let whole = format!(" {} ", words_of(&title.to_lowercase()).join(" "));
    let (mut best, mut most) = (String::new(), 0);
    for r in rooms {
        let n = r
            .words
            .iter()
            .filter(|w| {
                let want = words_of(w).join(" ");
                !want.is_empty()
                    && (whole.contains(&format!(" {want} "))
                        || (js::len(&want) >= 4 && whole.contains(&format!(" {want}"))))
            })
            .count();
        if n > most {
            most = n;
            best = r.id.clone();
        }
    }
    best
}

/// A chat as the office seats it.
pub trait Seated {
    fn id(&self) -> &str;
    fn title(&self) -> &str;
    fn started_by(&self) -> Option<&str>;
}
/// Whether a chat is on the board: the person started it, not another chat.
pub fn on_board(chat: &impl Seated) -> bool {
    chat.started_by().is_none_or(str::is_empty)
}
/// Where an agent sits: the room the person gave it, else the one its title belongs to, else the one of the chat
/// that started it, else the open office ("").
pub fn seat_of<'a, T: Seated>(chat: &'a T, office: &ProjectOffice, by_id: impl Fn(&str) -> Option<&'a T>) -> String {
    let mut at = Some(chat);
    for _ in 0..8 {
        let Some(c) = at else { break };
        if let Some(given) = office.seats.as_ref().and_then(|s| s.get(c.id())) {
            if given.is_empty() || office.rooms.iter().any(|r| &r.id == given) {
                return given.clone();
            }
        }
        let room = room_for(c.title(), &office.rooms);
        if !room.is_empty() {
            return room;
        }
        at = c.started_by().filter(|s| !s.is_empty()).and_then(&by_id);
    }
    String::new()
}

#[cfg(test)]
#[path = "office_tests.rs"]
mod tests;
