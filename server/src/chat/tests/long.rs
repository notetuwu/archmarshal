// A long chat: the older messages are summed up by the model first, and only the summary and what came after it are
// sent from then on.
use super::fake::Say::*;
use super::*;
use crate::shared::types::{ChatMessage, ModelMessage, ModelRole, Part, Role};

#[test]
fn a_long_chat_is_summed_up_first() {
    task::run(async {
        let h = here().await;
        crate::store::write_settings(&json!({ "ai": { "numCtx": 2048 } })).unwrap();
        let mut c = crate::store::new_chat();
        c.title = "Long".into();
        for i in 0..10 {
            let (q, a) = (format!("question {i} {}", "x".repeat(900)), format!("answer {i} {}", "y".repeat(900)));
            c.messages.push(ChatMessage { role: Role::User, text: Some(q.clone()), ..ChatMessage::default() });
            let parts = vec![Part::Text { text: a.clone() }];
            c.messages.push(ChatMessage { role: Role::Assistant, parts: Some(parts), ..ChatMessage::default() });
            c.history.push(ModelMessage { role: ModelRole::User, content: q, ..ModelMessage::default() });
            c.history.push(ModelMessage { role: ModelRole::Assistant, content: a, ..ModelMessage::default() });
        }
        crate::store::write_chat(&c).unwrap();
        h.fake.then(vec![Text("They asked ten questions.")]).then(vec![Text("Eleven.")]);
        let id = h.start(json!({ "chatId": c.id, "text": "how many?", "model": "ollama::m", "tools": false })).await;
        let ev = h.events(&id).await;
        assert_eq!(kinds(&ev), ["chat", "notice", "summary", "text", "done"], "{ev:?}");
        assert!(ev[1]["text"].as_str().unwrap().starts_with("The tools alone take about "), "{}", ev[1]);
        assert!(ev[1]["text"].as_str().unwrap().contains("and Ollama reads 2k at most"));
        assert_eq!(ev[2]["text"], "They asked ten questions.");
        // What the model was asked to sum up: everything before the last exchange.
        let sum = h.fake.asked(0)["messages"].clone();
        assert_eq!(
            sum[0]["content"],
            "You compress conversations so they can be continued later. Write only the summary."
        );
        let asked = sum[1]["content"].as_str().unwrap();
        assert!(asked.starts_with("The conversation since:\n\nUser: question 0"), "{}", js::cut(asked, 100));
        assert!(asked.contains("Assistant: answer 8") && !asked.contains("question 9"));
        // Then the answer, from the summary and what came after it.
        let then = h.fake.asked(1)["messages"].clone();
        let system = then[0]["content"].as_str().unwrap();
        assert!(system.ends_with(
            "\n\nEarlier in this conversation (summarized, the messages themselves are no longer shown to you):\nThey asked ten questions."
        ));
        let contents: Vec<String> = then.as_array().unwrap()[1..]
            .iter()
            .map(|m| js::cut(m["content"].as_str().unwrap(), 10).to_string())
            .collect();
        assert_eq!(contents, ["question 9", "answer 9 y", "how many?"]);
        let c = json_of(&chat(&id));
        assert_eq!(c["summary"], "They asked ten questions.");
        assert_eq!(c["summarized"], 18);
        assert_eq!(c["messages"][21]["parts"][0], json!({ "type": "summary", "text": "They asked ten questions." }));
        assert_eq!(c["messages"].as_array().unwrap().len(), 22, "the page keeps every message");
        // The next turn needs no summing up.
        h.fake.then(vec![Text("Yes.")]);
        h.start(json!({ "chatId": id, "text": "sure?", "model": "ollama::m", "tools": false })).await;
        assert_eq!(kinds(&h.events(&id).await), ["chat", "notice", "text", "done"]);
        assert_eq!(h.fake.count(), 3);
    });
}

#[test]
fn a_filling_chat_is_summed_up_while_the_person_reads() {
    task::run(async {
        let h = here().await;
        // (Ollama with 10k: room for 5k tokens. Seven long exchanges are about 4.2k: past 70%, not over.)
        crate::store::write_settings(&json!({ "ai": { "numCtx": 10000 } })).unwrap();
        let mut c = crate::store::new_chat();
        for i in 0..7 {
            let (q, a) = (format!("question {i} {}", "x".repeat(900)), format!("answer {i} {}", "y".repeat(900)));
            c.messages.push(ChatMessage { role: Role::User, text: Some(q.clone()), ..ChatMessage::default() });
            let parts = vec![Part::Text { text: a.clone() }];
            c.messages.push(ChatMessage { role: Role::Assistant, parts: Some(parts), ..ChatMessage::default() });
            c.history.push(ModelMessage { role: ModelRole::User, content: q, ..ModelMessage::default() });
            c.history.push(ModelMessage { role: ModelRole::Assistant, content: a, ..ModelMessage::default() });
        }
        crate::store::write_chat(&c).unwrap();
        h.fake.then(vec![Text("Seven.")]).then(vec![Text("They asked seven questions.")]);
        let id = h.start(json!({ "chatId": c.id, "text": "how many?", "model": "ollama::m", "tools": false })).await;
        assert_eq!(kinds(&h.events(&id).await), ["chat", "text", "done"], "no waiting for a summary in the turn");
        // Summed up after it, by itself.
        for _ in 0..50 {
            if chat(&id).summary.is_some() {
                break;
            }
            sleep(50).await;
        }
        let c = chat(&id);
        assert_eq!(c.summary.as_deref(), Some("They asked seven questions."));
        assert_eq!(c.summarized, Some(12), "all but the last two exchanges");
        // The next turn starts from it, without summing up again.
        h.fake.then(vec![Text("Yes.")]);
        h.start(json!({ "chatId": id, "text": "sure?", "model": "ollama::m", "tools": false })).await;
        assert_eq!(kinds(&h.events(&id).await), ["chat", "text", "done"]);
        let system = h.fake.asked(2)["messages"][0]["content"].as_str().unwrap().to_string();
        assert!(system.ends_with("They asked seven questions."), "{}", js::cut(&system, 80));
        assert_eq!(h.fake.count(), 3);
    });
}
