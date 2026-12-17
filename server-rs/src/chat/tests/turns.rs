// Plain turns: an answer, thinking, an error from the model's server, a panic, a retry, a redo, and a chat that is
// still working.
use super::fake::Say::*;
use super::*;

#[test]
fn a_plain_answer() {
    task::run(async {
        let h = here().await;
        for model in ["ollama::m", "fa::m"] {
            h.fake.then(vec![Text("Hello "), Wait(20), Text("there.")]);
            let id = h.start(json!({ "text": "hi\n\nthere", "model": model, "tools": false })).await;
            let ev = h.events(&id).await;
            assert_eq!(kinds(&ev), ["chat", "text", "done"], "{ev:?}");
            assert_eq!(ev[0]["title"], "hi there");
            assert_eq!(said(&ev, "text"), "Hello there.");
            assert!(ev.last().unwrap()["context"]["budget"].as_i64().unwrap() > 0, "the done says how full it is");
            let c = json_of(&chat(&id));
            assert_eq!(c["title"], "hi there");
            assert_eq!(c["messages"][0]["text"], "hi\n\nthere");
            let reply = &c["messages"][1];
            assert_eq!(reply["parts"], json!([{ "type": "text", "text": "Hello there." }]));
            assert_eq!(reply["model"], model);
            assert!(reply.get("writing").is_none(), "{reply}");
            assert_eq!(
                c["history"],
                json!([{ "role": "user", "content": "hi\n\nthere" }, { "role": "assistant", "content": "Hello there." }])
            );
            until("idle", || state(&id)["state"] == "idle").await;
            // (What the model was sent: its instructions, then the message.)
            let asked = h.fake.asked(h.fake.count() - 1);
            assert_eq!(asked["messages"][0]["role"], "system");
            assert_eq!(asked["messages"][1], json!({ "role": "user", "content": "hi\n\nthere" }));
            assert!(asked.get("tools").is_none(), "{asked}");
            // A page that comes when it's through is told it's done.
            assert_eq!(kinds(&h.events(&id).await), ["done"]);
        }
    });
}

#[test]
fn thinking_and_the_next_turn() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Think("Let me "), Think("see."), Text("Yes.")]);
        let id = h.start(json!({ "text": "Is it?", "model": "ollama::m", "tools": false })).await;
        let ev = h.events(&id).await;
        assert_eq!(kinds(&ev), ["chat", "thinking", "text", "done"]);
        assert_eq!(said(&ev, "thinking"), "Let me see.");
        let c = json_of(&chat(&id));
        assert_eq!(
            c["messages"][1]["parts"],
            json!([{ "type": "thinking", "text": "Let me see." }, { "type": "text", "text": "Yes." }])
        );
        // (What it thought isn't in what the model reads again.)
        assert_eq!(c["history"][1], json!({ "role": "assistant", "content": "Yes." }));
        // The next turn reads the whole conversation.
        h.fake.then(vec![Text("Sure.")]);
        let again = h.start(json!({ "chatId": id, "text": "Really?", "model": "ollama::m", "tools": false })).await;
        assert_eq!(again, id);
        h.events(&id).await;
        let msgs = h.fake.asked(1)["messages"].clone();
        assert_eq!(msgs.as_array().unwrap().len(), 4, "{msgs}");
        assert_eq!(msgs[3]["content"], "Really?");
        assert_eq!(chat(&id).messages.len(), 4);
        assert_eq!(chat(&id).title, "Is it?", "the name stays");
    });
}

#[test]
fn an_error_from_the_server_and_a_retry() {
    task::run(async {
        let h = here().await;
        for model in ["ollama::m", "fa::m"] {
            h.fake.then(vec![Wait(150), Fail(500, r#"{"error":"the model exploded"}"#)]);
            let id = h.start(json!({ "text": "go", "model": model, "tools": false })).await;
            let ev = h.events(&id).await;
            assert_eq!(kinds(&ev), ["chat", "error"]);
            assert_eq!(ev[1]["error"], "the model exploded");
            until("error", || state(&id)["state"] == "error").await;
            assert_eq!(state(&id)["doing"], "the model exploded");
            let c = json_of(&chat(&id));
            assert_eq!(c["messages"][1]["parts"], json!([]));
            assert!(c["messages"][1].get("writing").is_none());
            assert_eq!(c["history"][1], json!({ "role": "assistant", "content": "(no answer)" }));
            // Retried: the question and its empty answer are replaced, not added to.
            h.fake.then(vec![Text("Done.")]);
            h.start(json!({ "chatId": id, "text": "go", "model": model, "tools": false, "retry": true })).await;
            assert_eq!(kinds(&h.events(&id).await), ["chat", "text", "done"]);
            let c = json_of(&chat(&id));
            assert_eq!(c["messages"].as_array().unwrap().len(), 2, "{c}");
            assert_eq!(
                c["history"],
                json!([{ "role": "user", "content": "go" }, { "role": "assistant", "content": "Done." }])
            );
            until("idle", || state(&id)["state"] == "idle").await;
        }
    });
}

#[test]
fn a_panic_ends_the_turn_and_leaves_the_chat_usable() {
    task::run(async {
        let h = here().await;
        let id = h.start(json!({ "text": "(panic, please)", "model": "ollama::m", "tools": false })).await;
        let ev = h.events(&id).await;
        assert_eq!(kinds(&ev), ["chat", "error"]);
        assert_eq!(ev[1]["error"], "Something went wrong inside Archmarshal.");
        until("error", || state(&id)["state"] == "error").await;
        let c = chat(&id);
        assert!(c.messages[1].writing.is_none(), "the answer isn't left as being written");
        h.fake.then(vec![Text("Fine.")]);
        h.start(json!({ "chatId": id, "text": "and now?", "model": "ollama::m", "tools": false })).await;
        assert_eq!(said(&h.events(&id).await, "text"), "Fine.");
        until("idle", || state(&id)["state"] == "idle").await;
    });
}

#[test]
fn an_earlier_message_changed_and_sent_again() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Text("One.")]).then(vec![Text("Two.")]).then(vec![Text("Three.")]);
        let id = h.start(json!({ "text": "first", "model": "ollama::m", "tools": false })).await;
        h.events(&id).await;
        h.start(json!({ "chatId": id, "text": "second", "model": "ollama::m", "tools": false })).await;
        h.events(&id).await;
        h.start(json!({ "chatId": id, "text": "second, better", "model": "ollama::m", "tools": false, "redo": 2 }))
            .await;
        h.events(&id).await;
        let c = json_of(&chat(&id));
        let texts: Vec<&str> =
            c["history"].as_array().unwrap().iter().map(|m| m["content"].as_str().unwrap()).collect();
        assert_eq!(texts, ["first", "One.", "second, better", "Three."]);
        assert_eq!(c["messages"][2]["text"], "second, better");
        assert_eq!(c["messages"].as_array().unwrap().len(), 4);
        // (The model read only what's left.)
        assert_eq!(h.fake.asked(2)["messages"].as_array().unwrap().len(), 4);
        // An answer can't be sent again as a message. (A chat that was named: it fails as its turn, as in TypeScript.)
        h.start(json!({ "chatId": id, "text": "x", "model": "ollama::m", "redo": 1 })).await;
        until("error", || state(&id)["state"] == "error").await;
        assert_eq!(state(&id)["doing"], "That message can't be changed and sent again.");
        assert_eq!(chat(&id).messages.len(), 4, "nothing changed");
    });
}

#[test]
fn a_chat_that_is_still_working() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Text("Slow "), Wait(300), Text("answer.")]);
        let id = h.start(json!({ "text": "go", "model": "ollama::m", "tools": false })).await;
        let (status, got) = h.post("/api/runs", json!({ "chatId": id, "text": "again", "model": "ollama::m" })).await;
        assert_eq!(status, 409);
        assert_eq!(got["error"], "This chat is still working. Wait for it, or stop it first.");
        assert_eq!(state(&id)["state"], "working");
        assert_eq!(state(&id)["model"], "ollama::m");
        let all = h.get("/api/runs").await;
        assert!(all.as_array().unwrap().iter().any(|r| r["chatId"] == id.as_str()));
        until("writing", || state(&id)["doing"] == "Writing").await;
        h.events(&id).await;
        let (status, got) = h.post("/api/runs", json!({ "text": " ", "model": "ollama::m" })).await;
        assert_eq!((status, got), (400, json!({ "error": "Nothing to send" })));
        let (status, got) = h.post("/api/runs", json!({ "text": "x", "model": "nowhere::m" })).await;
        assert_eq!(status, 400);
        assert_eq!(got["error"], "Pick a model first (Settings → Local models or Online models adds them).");
    });
}

#[test]
#[ignore = "needs apps (live_apps) and own (own_app)"]
fn a_turn_of_a_conversation() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Text("Hello.")]);
        let talk = json!({ "work": "ollama::m" });
        let id = h.start(json!({ "text": "hi", "model": "ollama::m", "talk": talk })).await;
        assert_eq!(said(&h.events(&id).await, "text"), "Hello.");
        let asked = h.fake.asked(0);
        let system = asked["messages"][0]["content"].as_str().unwrap();
        assert!(system.contains("talking with the user by voice"), "{system}");
        let tools: Vec<&str> =
            asked["tools"].as_array().unwrap().iter().filter_map(|t| t["function"]["name"].as_str()).collect();
        assert!(tools.contains(&"tasks_start") && tools.contains(&"tasks_decide"), "{tools:?}");
    });
}
