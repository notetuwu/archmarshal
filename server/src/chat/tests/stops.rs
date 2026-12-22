// A turn stopped in the middle (what was written is kept, the state is right), what the person sends meanwhile (read
// at the next break, or sent now), and stopping it while a tool runs.
use super::fake::Say::*;
use super::*;

#[test]
fn stopped_in_the_middle() {
    task::run(async {
        let h = here().await;
        for model in ["ollama::m", "fa::m"] {
            h.fake.cut.set(false);
            h.fake.then(vec![Think("Hmm."), Text("Part one. "), Hang]);
            let id = h.start(json!({ "text": "write a lot", "model": model, "tools": false })).await;
            until("writing", || state(&id)["doing"] == "Writing").await;
            let page = h.events(&id);
            let stop = async {
                sleep(50).await;
                h.post(&format!("/api/runs/{id}/stop"), json!({})).await
            };
            let (ev, (status, got)) = futures_util::join!(page, stop);
            assert_eq!((status, got), (200, json!({ "ok": true })));
            // (A turn that was stopped just ends, for the page that stopped it.)
            assert_eq!(kinds(&ev), ["chat", "thinking", "text", "done"], "{ev:?}");
            until("idle", || state(&id)["state"] == "idle").await;
            assert!(state(&id).get("doing").is_none());
            let c = json_of(&chat(&id));
            let reply = &c["messages"][1];
            assert_eq!(
                reply["parts"],
                json!([{ "type": "thinking", "text": "Hmm." }, { "type": "text", "text": "Part one. " }])
            );
            assert!(reply.get("writing").is_none());
            assert_eq!(c["history"][1], json!({ "role": "assistant", "content": "Part one. " }));
            until("the server saw it go", || h.fake.cut.get()).await;
            // Stopped again: nothing runs.
            assert_eq!(h.post(&format!("/api/runs/{id}/stop"), json!({})).await.1, json!({ "ok": false }));
            // (A retry replaces only an answer that got nothing: this one stays.)
            h.fake.then(vec![Text("All of it.")]);
            h.start(json!({ "chatId": id, "text": "write a lot", "model": model, "tools": false, "retry": true }))
                .await;
            h.events(&id).await;
            assert_eq!(chat(&id).messages.len(), 4);
        }
    });
}

#[test]
fn stopped_while_a_tool_runs() {
    task::run(async {
        let h = here().await;
        let mut slow = tool("slow", |_| Ok("late".into()));
        slow.run = Rc::new(|_, _| {
            Box::pin(async {
                sleep(10_000).await;
                bail!("never")
            })
        });
        offer(vec![slow]);
        h.fake.then(vec![Call("slow", json!({}))]);
        let id = h.start(json!({ "text": "wait", "model": "ollama::m" })).await;
        until("the tool runs", || state(&id)["doing"] == "Used slow").await;
        assert!(crate::runs::stop_run(&id));
        let ev = h.events(&id).await;
        assert_eq!(kinds(ev.last().map(std::slice::from_ref).unwrap_or_default()), ["done"]);
        until("idle", || state(&id)["state"] == "idle").await;
        // (The island over the screen knows it's over; it once said "Compacting" for good after a stop.)
        #[cfg(windows)]
        crate::uia::overlay::change(|s| assert!(s.chat.as_deref() != Some(&id) || !s.busy));
        let c = json_of(&chat(&id));
        let part = &c["messages"][1]["parts"][0];
        assert_eq!((&part["status"], &part["note"]), (&json!("error"), &json!("Cancelled")));
        // (Every call has its result: the model's history stays whole.)
        let last = &c["history"].as_array().unwrap().last().unwrap().clone();
        assert_eq!(last["role"], "tool");
        assert_eq!(last["content"], "Cancelled by the user.");
        assert_eq!(last["toolName"], "slow");
    });
}

#[test]
fn a_message_sent_meanwhile() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Text("First."), Wait(300)]).then(vec![Text("Got that too.")]);
        let id = h.start(json!({ "text": "one", "model": "ollama::m", "tools": false })).await;
        until("writing", || state(&id)["doing"] == "Writing").await;
        let (status, q) = h.post(&format!("/api/runs/{id}/queue"), json!({ "text": "and two" })).await;
        assert_eq!(status, 200, "{q}");
        assert_eq!(q["text"], "and two");
        assert_eq!(state(&id)["queue"][0]["text"], "and two", "the left bar is told what waits");
        let ev = h.events(&id).await;
        assert_eq!(kinds(&ev), ["chat", "text", "queued", "text", "done"], "{ev:?}");
        assert_eq!(ev[2]["id"], q["id"]);
        let c = json_of(&chat(&id));
        let parts = c["messages"][1]["parts"].clone();
        assert_eq!(parts[1], json!({ "type": "queued", "id": q["id"], "text": "and two" }));
        assert_eq!(parts[2], json!({ "type": "text", "text": "Got that too." }));
        let texts: Vec<&str> =
            c["history"].as_array().unwrap().iter().map(|m| m["content"].as_str().unwrap()).collect();
        assert_eq!(texts, ["one", "First.", "and two", "Got that too."]);
        until("idle", || state(&id)["state"] == "idle").await;
        assert!(state(&id).get("queue").is_none());
        // Nothing runs any more: a message with a model is the next turn; one without is refused.
        let (status, got) = h.post(&format!("/api/runs/{id}/queue"), json!({ "text": "three" })).await;
        assert_eq!((status, got), (409, json!({ "error": "This chat isn't working any more: send it as a message." })));
        let (status, got) = h
            .post(&format!("/api/runs/{id}/queue"), json!({ "text": "three", "model": "ollama::m", "tools": false }))
            .await;
        assert_eq!((status, &got["started"]), (200, &json!(true)));
        h.events(&id).await;
        assert_eq!(chat(&id).messages.len(), 4);
        let (status, _) = h.post(&format!("/api/runs/{id}/queue/x/now"), json!({})).await;
        assert_eq!(status, 409);
    });
}

#[test]
fn a_message_sent_now_stops_the_turn_for_it() {
    task::run(async {
        let h = here().await;
        h.fake.then(vec![Text("Long "), Hang]).then(vec![Text("Now this.")]);
        let id = h.start(json!({ "text": "one", "model": "ollama::m", "tools": false })).await;
        until("writing", || state(&id)["doing"] == "Writing").await;
        let (_, q) = h.post(&format!("/api/runs/{id}/queue"), json!({ "text": "instead" })).await;
        let (_, q2) = h.post(&format!("/api/runs/{id}/queue"), json!({ "text": "later" })).await;
        let qid = q["id"].as_str().unwrap();
        let (status, got) = h.post(&format!("/api/runs/{id}/queue/{qid}/now"), json!({})).await;
        assert_eq!((status, got), (200, json!({ "ok": true })));
        // (The next turn is that message; the one behind it waits in that turn, which reads it at its next break.)
        until("answered", || chat(&id).messages.len() == 4 && chat(&id).messages[3].writing.is_none()).await;
        let c = chat(&id);
        let theirs: Vec<&str> = c.messages.iter().filter_map(|m| m.text.as_deref()).collect();
        assert_eq!(theirs, ["one", "instead"]);
        assert_eq!(
            json_of(&c.messages[1].parts),
            json!([{ "type": "text", "text": "Long " }]),
            "what was written stays"
        );
        let parts = json_of(&c.messages[3].parts);
        assert_eq!(parts[0], json!({ "type": "text", "text": "Now this." }));
        assert_eq!(parts[1], json!({ "type": "queued", "id": q2["id"], "text": "later" }));
        until("idle", || state(&id)["state"] == "idle").await;
    });
}

#[test]
fn an_answer_that_ends_empty_says_so() {
    task::run(async {
        let h = here().await;
        for model in ["ollama::m", "fa::m"] {
            h.fake.then(vec![Think("Hmm.")]);
            let id = h.start(json!({ "text": "say something", "model": model, "tools": false })).await;
            let ev = h.events(&id).await;
            assert!(kinds(&ev).contains(&"error".to_string()), "{ev:?}");
            // (Kept with the answer, for a page that opens the chat later.)
            let c = json_of(&chat(&id));
            assert!(c["messages"][1]["error"].as_str().is_some_and(|e| !e.is_empty()), "{c}");
            // Tried again: the answer that got nothing is replaced, and the error with it.
            h.fake.then(vec![Text("Something.")]);
            h.start(json!({ "chatId": id, "text": "say something", "model": model, "tools": false, "retry": true }))
                .await;
            h.events(&id).await;
            let c = json_of(&chat(&id));
            assert_eq!(c["messages"].as_array().unwrap().len(), 2, "{c}");
            assert!(c["messages"][1].get("error").is_none());
        }
    });
}
