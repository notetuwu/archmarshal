// tests/chat-index.test.ts: what the index holds fresh, after write_chat and delete_chat, after a file is added,
// changed or removed by something else, and what the search and the left bar read from it.
use super::*;
use crate::shared::types::{Chat, ChatMessage, Role};
use serde_json::{Value, json};
use std::fs;

fn chat(id: &str, title: &str, updated_at: i64, more: Value) -> Value {
    let mut c =
        json!({ "id": id, "title": title, "createdAt": 1, "updatedAt": updated_at, "messages": [], "history": [] });
    for (k, v) in more.as_object().unwrap() {
        c[k] = v.clone();
    }
    c
}
fn ids(l: &[std::rc::Rc<ChatInfo>]) -> Vec<String> {
    l.iter().map(|c| c.id.clone()).collect()
}

#[test]
fn the_index() {
    let _data = testing::folder();
    let chats = chats_dir();
    fs::create_dir_all(&chats).unwrap();
    let put = |c: Value| fs::write(chats.join(format!("{}.json", c["id"].as_str().unwrap())), c.to_string()).unwrap();
    put(chat(
        "aaaaaa-1",
        "Apples",
        10,
        json!({ "project": "p1", "color": 3, "messages": [
            { "role": "user", "text": "tell me about **pears**", "at": 5 },
            { "role": "assistant", "model": "m::one", "at": 6, "parts": [
                { "type": "text", "text": "Pears are green.\n\n```js\ncode()\n```" },
                { "type": "code", "kind": "agent", "tool": "Task", "id": "h1", "label": "Look", "status": "done" },
            ]},
        ]}),
    ));
    put(chat("bbbbbb-2", "Bananas", 20, json!({ "startedBy": "aaaaaa-1", "loop": { "status": "paused" } })));
    fs::write(chats.join("cccccc-3.json"), "{ not json").unwrap();

    // ---- Fresh ----
    assert_eq!(ids(&chat_infos()), ["bbbbbb-2", "aaaaaa-1"], "newest first, the broken file skipped");
    let a = chat_info("aaaaaa-1").unwrap();
    assert_eq!(
        (a.title.as_str(), a.project.as_deref(), a.color, a.model.as_deref(), a.writing),
        ("Apples", Some("p1"), Some(3), Some("m::one"), None)
    );
    assert_eq!(
        serde_json::to_value(&a.last).unwrap(),
        json!({ "text": "Pears are green.", "from": "assistant", "at": 6 })
    );
    assert_eq!(serde_json::to_value(&a.helpers).unwrap(), json!([{ "id": "h1", "name": "Look", "at": 6 }]));
    let b = chat_info("bbbbbb-2").unwrap();
    assert_eq!((b.loop_status.map(|s| s.as_str()), b.started_by.as_deref()), (Some("paused"), Some("aaaaaa-1")));
    assert!(chat_info("zzzzzz-9").is_none());
    let found: Vec<(String, Option<String>)> = list_chats("PEARS").into_iter().map(|s| (s.id, s.snippet)).collect();
    assert_eq!(found, [("aaaaaa-1".to_string(), Some("tell me about **pears**".to_string()))]);
    assert_eq!(list_chats("banana").iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["bbbbbb-2"]);
    assert_eq!(
        serde_json::to_value(&list_chats("")[0]).unwrap(),
        json!({ "id": "bbbbbb-2", "title": "Bananas", "updatedAt": 20 })
    );

    // ---- After write_chat and delete_chat ----
    let mut n = new_chat();
    n.title = "Cherries".into();
    n.updated_at = 30;
    n.messages.push(ChatMessage {
        role: Role::Assistant,
        at: 31,
        writing: Some(true),
        parts: Some(vec![]),
        ..Default::default()
    });
    write_chat(&n).unwrap();
    assert_eq!(ids(&chat_infos())[0], n.id);
    assert_eq!(chat_info(&n.id).unwrap().writing, Some(true));
    let mut apples: Chat = read_chat("aaaaaa-1").unwrap();
    apples.title = "Green apples".into();
    apples.updated_at = 40;
    apples.messages.push(ChatMessage {
        role: Role::User,
        text: Some("and plums?".into()),
        at: 41,
        ..Default::default()
    });
    write_chat(&apples).unwrap();
    assert_eq!(
        (chat_info("aaaaaa-1").unwrap().title.clone(), ids(&chat_infos())[0].clone()),
        ("Green apples".into(), "aaaaaa-1".into())
    );
    assert_eq!(list_chats("plums").iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["aaaaaa-1"]);
    delete_chat("bbbbbb-2");
    assert!(chat_info("bbbbbb-2").is_none() && !ids(&chat_infos()).contains(&"bbbbbb-2".to_string()));

    // ---- Changed outside this server ----
    put(chat("dddddd-4", "Dates", 50, json!({})));
    assert_eq!(chat_info("dddddd-4").unwrap().title, "Dates", "a new file is found when asked for");
    std::thread::sleep(std::time::Duration::from_millis(chat_index::CHECK_MS as u64 + 50));
    put(chat("cccccc-3", "Coconuts, mended", 60, json!({})));
    put(chat("dddddd-4", "Dried dates", 55, json!({})));
    fs::remove_file(chats.join(format!("{}.json", n.id))).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(chat_index::CHECK_MS as u64 + 50));
    assert_eq!(ids(&chat_infos()), ["cccccc-3", "dddddd-4", "aaaaaa-1"]);
    assert_eq!(chat_info("dddddd-4").unwrap().title, "Dried dates");
    assert!(chat_info(&n.id).is_none());
}

#[test]
fn settings_keep_their_format() {
    let data = testing::folder();
    let s = read_settings();
    assert_eq!(s.ai.strata_ctx, 131072);
    assert_eq!(s.theme.preset, "planner-dark");
    let s = write_settings(&json!({ "ai": { "keys": { "gemini": "abcdefgh1234" }, "servers": [{ "baseUrl": "http://pi:8080/v1/", "apiKey": "k-9999" }] } })).unwrap();
    assert_eq!(s.ai.keys.len(), 1);
    // A server sent again without its key keeps it.
    let id = s.ai.servers[0].id.clone();
    let s = write_settings(&json!({ "ai": { "servers": [{ "id": id, "baseUrl": "http://pi:8080/v1" }] } })).unwrap();
    assert_eq!(s.ai.servers[0].api_key.as_deref(), Some("k-9999"));
    let view = serde_json::to_value(settings_view(&s)).unwrap();
    assert_eq!(view["ai"]["keys"]["gemini"], json!({ "set": true, "hint": "…1234" }));
    assert_eq!(view["ai"]["servers"][0]["keyHint"], "…9999");
    assert!(view["ai"]["servers"][0].get("apiKey").is_none());
    let text = fs::read_to_string(data.path().join("settings.json")).unwrap();
    let keys: Vec<String> =
        serde_json::from_str::<Value>(&text).unwrap()["ai"].as_object().unwrap().keys().cloned().collect();
    assert_eq!(
        keys,
        [
            "ollamaUrl",
            "strataUrl",
            "strataModel",
            "strataCtx",
            "strataEffort",
            "codeEffort",
            "strataIdle",
            "strataRate",
            "basaltUrl",
            "basaltDir",
            "basaltPacks",
            "basaltLast",
            "basaltCtx",
            "basaltRam",
            "basaltVision",
            "basaltEffort",
            "basaltCodeEffort",
            "basaltThinkLimit",
            "basaltIdle",
            "autoStart",
            "findLocal",
            "servers",
            "keys",
            "defaultModel",
            "numCtx",
            "claudeWindow",
            "localHelpers",
            "instructions",
            "geminiProject"
        ]
    );
    assert!(text.contains("\n  \"ai\": {\n    \"ollamaUrl\""), "two spaces, as JSON.stringify(…, null, 2)");
    assert!(text.contains("\"strataRate\": 0,") && text.contains("\"fontSize\": 14,"), "whole numbers without .0");
}

#[test]
fn one_model_at_startup_and_claude_s_context_in_bounds() {
    let _data = testing::folder();
    let s =
        write_settings(&json!({ "ai": { "autoStart": { "strata": true, "basalt": true }, "claudeWindow": 1000000 } }))
            .unwrap();
    assert!(s.ai.auto_start.strata && !s.ai.auto_start.basalt);
    assert_eq!(s.ai.claude_window, 1_000_000);
    let s = write_settings(&json!({ "ai": { "claudeWindow": 5 } })).unwrap();
    assert_eq!(s.ai.claude_window, 0);
}
