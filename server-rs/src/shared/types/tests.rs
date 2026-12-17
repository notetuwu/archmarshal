// The types read and write exactly the TypeScript's JSON: parts (and a part inside an event), what this server
// doesn't know kept as it was, buttons, places, numbers without ".0".
use super::*;
use serde_json::{Value, json};

fn round<T: serde::Serialize + serde::de::DeserializeOwned>(v: Value) -> Value {
    serde_json::to_value(serde_json::from_value::<T>(v).expect("read")).expect("written")
}

#[test]
fn parts_round_trip() {
    let parts = json!([
        { "type": "text", "text": "hi" },
        { "type": "summary", "text": "so far" },
        { "type": "thinking", "text": "hm" },
        { "type": "tool", "id": "t1", "app": "trip", "name": "plan", "label": "Planning", "status": "done",
          "card": { "title": "Route", "actions": [{ "label": "Open", "do": "open", "target": { "day": 2 } },
                                                   { "label": "Ask", "primary": true, "do": "ask", "focus": { "label": "Day 2", "value": 2 } }],
                    "map": { "points": [{ "lat": 47.5, "lng": 8 }], "lines": [{ "points": [[1, 2.5]] }] } },
          "made": { "kind": "chat", "id": "c", "name": "N" } },
        { "type": "research", "id": "r1", "status": "running", "queries": ["q"], "sources": [], "skipped": [] },
        { "type": "code", "id": "s1", "tool": "Bash", "kind": "run", "label": "Ran", "status": "done", "command": "ls",
          "todos": [{ "text": "a", "status": "in_progress" }], "answers": { "Q?": "Yes" }, "circled": true, "ms": 1200 },
        { "type": "queued", "id": "q1", "text": "and this", "images": [{ "type": "image/png", "data": "AA==" }] },
        { "type": "chart", "anything": [1, 2] },
        { "type": "code", "id": "s2", "kind": "unheard-of" },
    ]);
    let read: Vec<Part> = serde_json::from_value(parts.clone()).unwrap();
    assert_eq!(serde_json::to_value(&read).unwrap(), parts);
    let kinds: Vec<&str> = read.iter().map(Part::kind).collect();
    assert_eq!(kinds, ["text", "summary", "thinking", "tool", "research", "code", "queued", "chart", "code"]);
    assert!(matches!(read[5], Part::Code(_)) && matches!(read[8], Part::Other(_)), "a step of an unknown kind is kept");
}

#[test]
fn a_part_inside_an_event() {
    for ev in [
        json!({ "type": "code", "part": { "type": "code", "id": "s", "tool": "Read", "kind": "read", "label": "Read x", "status": "running" } }),
        json!({ "type": "tool", "part": { "type": "tool", "id": "t", "app": "a", "name": "n", "label": "l", "status": "asking", "ask": "OK?" } }),
        json!({ "type": "research", "part": { "type": "research", "id": "r", "status": "done", "queries": [], "sources": [{ "n": 1, "url": "u", "title": "t", "site": "s", "cited": true }], "skipped": [] } }),
        json!({ "type": "rate", "tokS": 12.5, "doing": "Writing" }),
        json!({ "type": "go", "to": { "kind": "new-chat" } }),
        json!({ "type": "setting", "id": "voice.speed", "value": 1.25 }),
        json!({ "type": "done", "context": { "used": 100, "budget": 6000, "harness": true } }),
        json!({ "type": "done" }),
    ] {
        assert_eq!(round::<ChatEvent>(ev.clone()), ev);
    }
}

#[test]
fn chats_round_trip() {
    let chat = json!({
        "id": "abcdef-1", "title": "T", "createdAt": 1, "updatedAt": 2,
        "messages": [{ "role": "user", "text": "x", "at": 3, "from": { "chatId": "c", "title": "Other" } },
                     { "role": "assistant", "at": 4, "writing": true, "resume": { "session": "s", "at": "m" }, "parts": [] }],
        "history": [{ "role": "assistant", "content": "", "toolCalls": [{ "id": "1", "name": "f", "args": { "a": 1 } }] }],
        "focus": null,
        "code": { "folder": "C:\\x", "allow": "edits", "fork": {} },
        "place": { "kind": "worktree", "path": "p", "branch": "b" },
        "loop": { "goal": "g", "status": "building", "items": [], "rounds": [{ "n": 1, "startedAt": 5, "changed": { "files": 1, "added": 2, "removed": 0 } }],
                  "assumptions": [], "questions": [], "maxRounds": 12, "maxMinutes": 240, "judgeEvery": 2, "judge": "", "finalJudge": "",
                  "quiet": true, "startedAt": 5, "workedMinutes": 1.5 },
    });
    assert_eq!(round::<Chat>(chat.clone()), chat);
    let mut no_focus = chat.clone();
    no_focus.as_object_mut().unwrap().remove("focus");
    assert_eq!(round::<Chat>(no_focus.clone()), no_focus, "a focus never set stays unset");
    let old = json!({ "app": "trip", "trip": { "id": 4 } });
    assert_eq!(round::<Focus>(old.clone()), old, "a focus of an older shape is kept");
}
