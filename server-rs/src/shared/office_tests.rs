// tests/office.test.ts, the part that is shared/office.ts's own: what's kept of what was sent, and who sits where.
use super::*;
use serde_json::json;
use std::collections::HashMap;

#[test]
fn what_is_kept() {
    assert_eq!(serde_json::to_value(office_of(&Value::Null, &[])).unwrap(), json!({ "rooms": [] }));
    let o = office_of(
        &json!({ "rooms": [
            { "id": "a", "name": " Left  bar ", "kind": "castle", "colour": "gold", "words": ["CSS", "css", 4, ""] },
            { "name": "" },
            { "id": "a", "name": "Mail", "kind": "mail", "colour": "rose" },
        ]}),
        &[],
    );
    assert_eq!(
        serde_json::to_value(&o.rooms).unwrap(),
        json!([
            { "id": "a", "name": "Left bar", "kind": "general", "colour": "green", "words": ["css"] },
            { "id": "r3", "name": "Mail", "kind": "mail", "colour": "rose", "words": [] },
        ])
    );
    let chats = ["one", "two", "four"].map(String::from);
    let o = office_of(
        &json!({ "rooms": [{ "id": "a", "name": "A" }], "seats": { "one": "a", "two": "gone", "three": "a", "four": "" } }),
        &chats,
    );
    assert_eq!(serde_json::to_value(o.seats).unwrap(), json!({ "one": "a", "four": "" }));
    let many: Vec<Value> = (0..20).map(|i| json!({ "name": format!("R{i}") })).collect();
    assert_eq!(office_of(&json!({ "rooms": many }), &[]).rooms.len(), 8);
}

struct C {
    id: &'static str,
    title: &'static str,
    started_by: Option<&'static str>,
}
impl Seated for C {
    fn id(&self) -> &str {
        self.id
    }
    fn title(&self) -> &str {
        self.title
    }
    fn started_by(&self) -> Option<&str> {
        self.started_by
    }
}

#[test]
fn who_sits_where() {
    let office = office_of(
        &json!({
            "rooms": [
                { "id": "ui", "name": "Interface", "words": ["ui", "left bar", "wallpaper"] },
                { "id": "qa", "name": "Tests", "words": ["test", "flaky"] },
            ],
            "seats": { "moved": "qa" },
        }),
        &["moved".to_string()],
    );
    for (title, want) in [
        ("Fix the UI", "ui"),
        ("build the thing", ""),
        ("The left bar jumps", "ui"),
        ("left a bar", ""),
        ("Two flaky tests in the left bar", "qa"),
        ("Wallpapers", "ui"),
        ("", ""),
    ] {
        assert_eq!(room_for(title, &office.rooms), want, "{title:?}");
    }
    let chats = [
        C { id: "moved", title: "the ui", started_by: None },
        C { id: "boss", title: "flaky", started_by: None },
        C { id: "helper", title: "look at this", started_by: Some("boss") },
        C { id: "loop", title: "x", started_by: Some("loop") },
    ];
    let by_id: HashMap<&str, &C> = chats.iter().map(|c| (c.id, c)).collect();
    let seats: Vec<String> = chats.iter().map(|c| seat_of(c, &office, |id| by_id.get(id).copied())).collect();
    assert_eq!(seats, ["qa", "qa", "qa", ""]);
    let board: Vec<&str> = chats.iter().filter(|c| on_board(*c)).map(|c| c.id).collect();
    assert_eq!(board, ["moved", "boss"]);
}
