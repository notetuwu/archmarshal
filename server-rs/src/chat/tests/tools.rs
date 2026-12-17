// Tools over several rounds: the calls run, their results go back to the model, a failing tool is told and then taken
// away, and a model that can't use tools still answers.
use super::fake::Say::*;
use super::*;

fn add() -> crate::apps::LiveTool {
    tool("add", |a| {
        let n = |k: &str| a.get(k).and_then(Value::as_i64).unwrap_or(0);
        Ok(format!("{}", n("a") + n("b")))
    })
}

#[test]
fn tools_over_several_rounds() {
    task::run(async {
        let h = here().await;
        offer(vec![add()]);
        for model in ["ollama::m", "fa::m"] {
            let first = h.fake.count();
            h.fake
                .then(vec![Text("Adding."), Call("add", json!({ "a": 1, "b": 2 }))])
                .then(vec![Call("add", json!({ "a": 3, "b": 4 }))])
                .then(vec![Text("3 and 7.")]);
            let id = h.start(json!({ "text": "add them", "model": model })).await;
            let ev = h.events(&id).await;
            assert_eq!(kinds(&ev), ["chat", "text", "tool", "tool", "tool", "tool", "text", "done"], "{ev:?}");
            let steps: Vec<&str> = ev.iter().filter_map(|e| e["part"]["status"].as_str()).collect();
            assert_eq!(steps, ["running", "done", "running", "done"]);
            assert_eq!(h.fake.count() - first, 3);
            // (The model is offered the tool, and reads every result.)
            let one = h.fake.asked(first);
            assert_eq!(one["tools"][0]["function"]["name"], "add");
            let three = h.fake.asked(first + 2)["messages"].clone();
            let roles: Vec<&str> = three.as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
            assert_eq!(roles, ["system", "user", "assistant", "tool", "assistant", "tool"]);
            assert_eq!(three[3]["content"], "3");
            assert_eq!(three[5]["content"], "7");
            let c = json_of(&chat(&id));
            let parts = c["messages"][1]["parts"].as_array().unwrap().clone();
            let kinds: Vec<&str> = parts.iter().map(|p| p["type"].as_str().unwrap()).collect();
            assert_eq!(kinds, ["text", "tool", "tool", "text"]);
            assert_eq!(parts[1]["status"], "done");
            assert_eq!(parts[1]["label"], "Used add");
            assert_eq!(parts[1]["app"], "test");
            let h_roles: Vec<&str> =
                c["history"].as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
            assert_eq!(h_roles, ["user", "assistant", "tool", "assistant", "tool", "assistant"]);
            assert_eq!(c["history"][2]["toolName"], "add");
            assert_eq!(c["history"][1]["toolCalls"][0]["args"], json!({ "a": 1, "b": 2 }));
            assert_eq!(c["history"][1]["content"], "Adding.");
            until("idle", || state(&id)["state"] == "idle").await;
        }
    });
}

#[test]
fn a_failing_tool_is_told_then_taken_away() {
    task::run(async {
        let h = here().await;
        offer(vec![tool("broken", |_| bail!("no such row"))]);
        let call = || Call("broken", json!({}));
        h.fake.then(vec![call()]).then(vec![call()]).then(vec![call()]).then(vec![Text("Sorry, it's broken.")]);
        let id = h.start(json!({ "text": "try it", "model": "ollama::m" })).await;
        let ev = h.events(&id).await;
        assert_eq!(said(&ev, "text"), "Sorry, it's broken.");
        let c = json_of(&chat(&id));
        let tools: Vec<&Value> = c["history"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").collect();
        assert_eq!(tools[0]["content"], "The tool failed: no such row");
        assert_eq!(
            tools[1]["content"],
            "The tool failed: no such row\nIt failed again. Do not call it another time: tell the user in a sentence what went wrong and what they can do."
        );
        let part = &c["messages"][1]["parts"][0];
        assert_eq!((&part["status"], &part["note"]), (&json!("error"), &json!("no such row")));
        // (Three times: no more tools this turn, so what it writes next is the answer.)
        assert!(h.fake.asked(2).get("tools").is_some());
        assert!(h.fake.asked(3).get("tools").is_none(), "{}", h.fake.asked(3));
        // A tool that isn't there.
        h.fake.then(vec![Call("nothing", json!({}))]).then(vec![Text("Hm.")]);
        h.start(json!({ "chatId": id, "text": "again", "model": "ollama::m" })).await;
        h.events(&id).await;
        let last = chat(&id).history.iter().rev().find(|m| m.tool_name.is_some()).unwrap().content.clone();
        assert_eq!(last, "The tool failed: There is no tool called nothing.");
    });
}

#[test]
fn a_model_that_cant_use_tools_still_answers() {
    task::run(async {
        let h = here().await;
        offer(vec![add()]);
        h.fake
            .then(vec![Fail(400, r#"{"error":"registry.ollama.ai/library/m does not support tools"}"#)])
            .then(vec![Text("Hi.")]);
        let id = h.start(json!({ "text": "hello", "model": "ollama::m" })).await;
        let ev = h.events(&id).await;
        let notice = ev.iter().find(|e| e["type"] == "notice").expect("a notice");
        assert_eq!(
            notice["text"],
            "This model can't use tools, so it answers without your apps. Pick another model for app questions."
        );
        assert_eq!(said(&ev, "text"), "Hi.");
        assert!(h.fake.asked(1).get("tools").is_none());
    });
}
