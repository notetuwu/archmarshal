// Conversation mode's pieces: a turn's conversation part read from a request, what the conversation model is told (its
// manner before the rules), the news of a task, and the page's log (tests/manner.test.ts, tests/talk-tools.test.ts).
use super::*;
use crate::store::{new_chat, write_chat};

#[test]
fn a_turns_conversation_part() {
    assert!(talk_of(&json!({ "talk": { "work": 3 } })).is_none());
    assert!(talk_of(&json!({})).is_none());
    let t = talk_of(
        &json!({ "tools": false, "talk": { "work": "a::b", "news": "bad id!", "think": false, "most": 1000 } }),
    )
    .unwrap();
    assert_eq!((t.work.as_str(), t.news, t.think, t.just, t.most), ("a::b", None, Some(false), Some(true), Some(4000)));
    let t = talk_of(
        &json!({ "talk": { "work": "a::b", "news": "task-1", "most": 12345.6, "manner": { "preset": "terse" } } }),
    )
    .unwrap();
    assert_eq!((t.news.as_deref(), t.most, t.just), (Some("task-1"), Some(12346), None));
    assert_eq!(
        t.manner.map(|m| m.preset),
        crate::shared::manner::manner_of(&json!({ "preset": "terse" })).map(|m| m.preset)
    );
    assert_eq!(talk_of(&json!({ "talk": { "work": "a::b", "most": 1e9 } })).unwrap().most, Some(200_000));
}

#[test]
fn what_the_conversation_model_is_told() {
    let _data = crate::store::testing::folder();
    let mut chat = new_chat();
    chat.title = "[TEST] manner".into();
    write_chat(&chat).unwrap();
    let plain = talk_system(&chat, &talk_of(&json!({ "talk": { "work": "x::y" } })).unwrap(), None);
    assert!(!plain.to_lowercase().contains("manner"), "{plain}");
    assert!(plain.contains("one to three short sentences of plain speech, at most about 40 words"));
    assert!(plain.contains("Tasks are done by y, without a folder (it can use the user's apps)."));
    let butler = talk_of(&json!({ "talk": { "work": "x::y", "manner": { "preset": "butler", "address": "sir" } } }));
    let butler = talk_system(&chat, &butler.unwrap(), None);
    let at = |w: &str| butler.find(w).unwrap_or(usize::MAX);
    assert!(at("like a seasoned butler") < at("Answer in one to three"), "{butler}");
    assert!(at("Answer in one to three") < at("Never decide in their place"));
    assert!(butler.contains("Everything after this is a rule that holds in every manner and wins over it: ask before any change, never decide in the user's place"));
    let news = talk_of(&json!({ "talk": { "work": "x::y", "news": "abc", "manner": { "preset": "terse" } } })).unwrap();
    assert!(news.manner.is_some(), "news keeps its manner");
    let just = talk_system(&chat, &talk_of(&json!({ "tools": false, "talk": { "work": "x::y" } })).unwrap(), None);
    assert!(just.contains("You have no tools in this conversation"));
    assert!(!just.contains("tasks_decide"));
}

#[test]
fn the_news_of_a_task() {
    let _data = crate::store::testing::folder();
    let me = new_chat();
    write_chat(&me).unwrap();
    let mut task = new_chat();
    task.title = "Sort the files".into();
    task.started_by = Some(me.id.clone());
    write_chat(&task).unwrap();
    assert_eq!(tasks::tasks_of(&me.id), [task.id.clone()]);
    assert_eq!(tasks_now(&me), format!("Your tasks so far:\n- {} \"Sort the files\": idle", js::cut(&task.id, 8)));
    let (text, title) = news_of(&me.id, &task.id).unwrap();
    assert_eq!(title, "Sort the files");
    assert_eq!(text, "Finished. Its report:\n(It ended without writing an answer.)");
    assert!(news_of("someone else", &task.id).is_none());
    assert_eq!(tasks::name_of("ollama::qwen3:8b"), "qwen3:8b");
    assert_eq!(tasks::name_of("plain"), "plain");
}

#[test]
fn the_pages_log() {
    let data = crate::store::testing::folder();
    talk_logged(&json!({ "rows": [{ "t": 0, "ev": "heard", "x": "hello\n  there" }, { "ev": "said" }] }));
    talk_logged(&json!({ "rows": "no" }));
    let log = std::fs::read_to_string(data.path().join("logs").join("talk.log")).unwrap();
    let lines: Vec<&str> = log.lines().collect();
    assert_eq!(lines.len(), 2);
    assert!(lines[0].ends_with(" heard hello there"), "{log}");
    assert!(lines[1].ends_with(" said "), "{log}");
}
