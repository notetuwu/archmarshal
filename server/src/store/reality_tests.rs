// Run by hand against real chat folders (read only): every chat is read, written again and compared with what was
// on disk, and the index's light reading is compared with the whole one. Only counts and the key paths that differ
// are printed, never what the chats say.
//   REALITY_CHATS="dir1;dir2" cargo test reality -- --ignored --nocapture
use super::chat_info::info_of;
use super::light::{Light, Seen};
use crate::shared::types::Chat;
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;

fn same_number(a: &serde_json::Number, b: &serde_json::Number) -> bool {
    a == b || a.as_f64() == b.as_f64()
}
/// The paths where two values differ (array indexes as []), counted.
fn diff(a: &Value, b: &Value, path: &str, out: &mut BTreeMap<String, usize>) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for (k, v) in x {
                match y.get(k) {
                    Some(w) => diff(v, w, &format!("{path}.{k}"), out),
                    None => *out.entry(format!("{path}.{k} (dropped)")).or_default() += 1,
                }
            }
            for k in y.keys().filter(|k| !x.contains_key(*k)) {
                *out.entry(format!("{path}.{k} (added)")).or_default() += 1;
            }
        }
        (Value::Array(x), Value::Array(y)) if x.len() == y.len() => {
            for (v, w) in x.iter().zip(y) {
                diff(v, w, &format!("{path}[]"), out);
            }
        }
        (Value::Number(x), Value::Number(y)) if same_number(x, y) => {}
        _ if a == b => {}
        _ => *out.entry(format!("{path} (changed)")).or_default() += 1,
    }
}

/// An error message without what it quotes.
fn bare(e: &str) -> String {
    re!(r#""[^"]*""#).replace_all(e, "\"…\"").into_owned()
}
/// Which field of a chat can't be read, and why (without its contents).
fn why(orig: &Value, e: &str) {
    use crate::shared::types::ChatMessage;
    println!("chat: {}", bare(e));
    for (k, v) in orig.as_object().into_iter().flatten() {
        let mut one = serde_json::json!({ "id": "x", k.clone(): v.clone() });
        if k != "messages" {
            one["messages"] = serde_json::json!([]);
        }
        if let Err(e) = serde_json::from_value::<Chat>(one) {
            let keys: Vec<&String> = v.as_object().map(|o| o.keys().collect()).unwrap_or_default();
            println!("  field {k} {keys:?}: {}", bare(&e.to_string()));
        }
    }
    for (i, m) in orig["messages"].as_array().into_iter().flatten().enumerate() {
        if let Err(e) = ChatMessage::deserialize(m) {
            let keys: Vec<&String> = m.as_object().map(|o| o.keys().collect()).unwrap_or_default();
            println!("  message {i} {keys:?}: {}", bare(&e.to_string()));
        }
    }
}

#[test]
#[ignore]
fn reality() {
    let dirs = std::env::var("REALITY_CHATS").unwrap_or_default();
    let (mut files, mut bad_json, mut unread, mut light_unread, mut info_differs) = (0, 0, 0, 0, 0);
    let mut diffs = BTreeMap::new();
    let mut others = BTreeMap::new();
    for dir in dirs.split(';').filter(|d| !d.is_empty()) {
        for e in std::fs::read_dir(dir).expect("the folder").flatten() {
            let p = e.path();
            if p.extension().is_none_or(|x| x != "json") {
                continue;
            }
            files += 1;
            let bytes = std::fs::read(&p).unwrap_or_default();
            let Ok(orig) = serde_json::from_slice::<Value>(&bytes) else {
                bad_json += 1;
                continue;
            };
            let chat = match serde_json::from_slice::<Chat>(&bytes) {
                Ok(c) => c,
                Err(e) => {
                    unread += 1;
                    why(&orig, &e.to_string());
                    continue;
                }
            };
            for m in &chat.messages {
                for part in m.parts.iter().flatten() {
                    if let crate::shared::types::Part::Other(v) = part {
                        let kind = v.get("type").and_then(Value::as_str).unwrap_or("?").to_string();
                        *others.entry(kind.clone()).or_insert(0) += 1;
                        if kind == "tool" {
                            if let Err(e) = crate::shared::types::ToolPart::deserialize(v) {
                                println!("tool part: {}", bare(&e.to_string()));
                            }
                        }
                    }
                }
            }
            let again = serde_json::to_value(&chat).expect("written");
            diff(&orig, &again, "", &mut diffs);
            match serde_json::from_slice::<Light>(&bytes) {
                Ok(mut l) => {
                    let a = info_of(l.seen(), &l.messages);
                    let b = info_of(Seen::of(&chat), &chat.messages);
                    if a != b {
                        info_differs += 1;
                    }
                }
                Err(_) => light_unread += 1,
            }
        }
    }
    println!("files {files}, not JSON {bad_json}, not read as a chat {unread}, not read lightly {light_unread}");
    println!("index info differs between light and whole: {info_differs}");
    println!("parts kept as they were, by type: {others:?}");
    for (k, n) in &diffs {
        println!("differs {n:>6}  {k}");
    }
}
