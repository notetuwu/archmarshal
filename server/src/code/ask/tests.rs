// The quick questions: what the model is told, the refusals, an answer written by a fake Ollama and read in pieces,
// and "Continue in a chat".
use super::chat::make_chat;
use super::jobs::{poll, start, stop};
use super::prompt::{about_of, messages_of};
use crate::base::*;
use crate::shared::types::ModelRole;

fn asked() -> Value {
    json!({
        "model": "ollama::qwen3:1.7b", "path": "C:\\p\\src\\a.ts", "rel": "src/a.ts", "language": "TypeScript!",
        "lines": { "from": 10, "to": 12 }, "kind": "function", "name": "add\n  two", "code": "function add() {\r\n}",
        "before": "// top\n", "beforeFrom": 1, "after": "x\ny", "afterFrom": 13, "question": " what does it do? "
    })
}

#[test]
fn what_the_model_is_told() {
    let b = asked();
    let a = about_of(&b).unwrap();
    assert_eq!(
        (a.language.as_str(), a.name.as_str(), a.code.as_str()),
        ("TypeScript", "add two", "function add() {\n}")
    );
    let m = messages_of(&a, &b).unwrap();
    assert_eq!(m.len(), 2);
    assert_eq!(m[0].role, ModelRole::System);
    assert_eq!(
        m[1].content,
        "I'm looking at src/a.ts (TypeScript). My question is about the function add two (lines 10–12):\n\n```typescript\nfunction add() {\n}\n```\n\nFor context, the file before it (lines 1–9):\n```typescript\n// top\n\n```\n\nAnd after it (lines 13–14):\n```typescript\nx\ny\n```\n\nMy question: what does it do?"
    );
    // (Turns so far: the code goes with the first; a fence the code holds is made longer.)
    let mut b = asked();
    b["turns"] = json!([{ "q": "first?", "a": "One." }, { "q": "", "a": "dropped" }]);
    b["code"] = json!("a ``` b");
    b["kind"] = json!("line");
    b["lines"] = json!({ "from": 3, "to": 1 });
    b["before"] = json!("  ");
    let a = about_of(&b).unwrap();
    let m = messages_of(&a, &b).unwrap();
    assert_eq!(m.len(), 4);
    assert!(m[1].content.starts_with(
        "I'm looking at src/a.ts (TypeScript). My question is about line 3:\n\n````typescript\na ``` b\n````"
    ));
    assert!(m[1].content.ends_with("My question: first?"));
    assert_eq!((m[2].content.as_str(), m[3].content.as_str()), ("One.", "what does it do?"));
}

#[test]
fn refused() {
    let _data = crate::store::testing::folder();
    let e = |b: Value| start(&b).err().map(|e| (e.status, e.message)).unwrap();
    assert_eq!(e(json!({})), (Some(400), "Pick a model first: the menu beside Send.".into()));
    assert_eq!(
        e(json!({ "model": "nowhere::m1" })),
        (Some(400), "The model picked here (m1) isn't there any more. Pick another one.".into())
    );
    assert_eq!(
        e(json!({ "model": "plain" })).1,
        "The model picked here (lain) isn't there any more. Pick another one."
    );
    let mut b = asked();
    b["code"] = json!(5);
    assert_eq!(e(b), (Some(400), "A question needs the code it's about and its file's name.".into()));
    let mut b = asked();
    b["question"] = json!("  ");
    assert_eq!(e(b), (Some(400), "Type a question first.".into()));
}

#[test]
fn an_answer_read_in_pieces() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let fake = crate::ai::fake::fake_models().await;
        let ai = json!({ "findLocal": false, "ollamaUrl": fake.url() });
        crate::store::write_settings(&json!({ "ai": ai, "apps": [] })).unwrap();
        let id = serde_json::to_value(start(&asked()).unwrap()).unwrap()["id"].as_str().unwrap().to_string();
        let (mut text, mut at) = (String::new(), 0);
        for _ in 0..50 {
            let p = serde_json::to_value(poll(&id, at).await.unwrap()).unwrap();
            text.push_str(p["text"].as_str().unwrap());
            at = p["at"].as_u64().unwrap() as usize;
            assert!(p.get("error").is_none(), "{p}");
            if p["done"] == true {
                break;
            }
        }
        assert_eq!(text.trim(), crate::ai::fake::SAID);
        let p = serde_json::to_value(poll(&id, 1000).await.unwrap()).unwrap();
        assert_eq!((p["text"].as_str(), p["done"].as_bool()), (Some(""), Some(true)));
        stop(&id);
        let e = poll("nothing-of-that-name", 0).await.err().unwrap();
        assert_eq!(e.status, Some(404));
    });
}

#[test]
fn continued_in_a_chat() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let mut b = asked();
        let e = make_chat(&b).await.err().unwrap();
        assert_eq!(e.message, "Ask something first: a chat is made of the questions and their answers.");
        b["turns"] =
            json!([{ "q": "What\n is  it?", "a": "A sum.", "model": "ollama::m" }, { "q": "And?", "a": "No more." }]);
        b["code"] = json!("x ``` y");
        let made = serde_json::to_value(make_chat(&b).await.unwrap()).unwrap();
        assert!(made.get("project").is_none());
        let chat = crate::store::read_chat(made["chatId"].as_str().unwrap()).unwrap();
        assert_eq!(chat.title, "What is it?");
        assert_eq!(
            chat.messages[0].text.as_deref(),
            Some("What\n is  it?\n\n[File: src/a.ts, lines 10–12 (add two)]\n```\nx ''' y\n```")
        );
        assert_eq!(chat.messages[1].model.as_deref(), Some("ollama::m"));
        assert_eq!(chat.messages[3].model, None);
        assert_eq!(chat.history.len(), 4);
        assert!(chat.messages[0].at < chat.messages[1].at && chat.messages[1].at < chat.messages[2].at);
    });
}
