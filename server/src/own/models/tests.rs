// The model tools (tests/own-settings.test.ts, its part on models), with reach.rs's stubs (settings/stubs.rs): called
// from the settings' test, which sets them up.
use crate::base::*;
use crate::own::Kind;
use crate::own::settings::stubs::{Shared, run_of};
use crate::own::testing::{Asked, call, ctx};
use crate::store::read_settings;

pub(crate) async fn models(w: &Shared, id: &str, asked: &Asked) {
    let c = || ctx(id, Kind::Chat, true);
    let yes = |tool: &'static str, a: Value| {
        let (c, ask) = (c(), asked.says(true));
        async move { call(tool, a, c, ask).await.map(|r| r.text).unwrap_or_else(|e| panic!("{tool}: {}", e.message)) }
    };
    let refused = |name: &'static str, tool: &'static str, a: Value, expect: &'static str| {
        let (c, ask) = (c(), asked.says(true));
        async move {
            match call(tool, a, c, ask).await {
                Ok(r) => panic!("{name}: answered {}", r.text),
                Err(e) => assert!(re::build(expect).is_match(&e.message), "{name}: {}", e.message),
            }
        }
    };
    let called =
        |m: &str, p: &str, f: &dyn Fn(&Value) -> bool| w.borrow().calls.iter().any(|x| x.0 == m && x.1 == p && f(&x.2));
    let set_runs = |r: Vec<crate::shared::projects::ChatRun>| w.borrow_mut().runs = r;

    let listed = yes("models_list", json!({})).await;
    assert!(listed.contains("Strata: serving Balanced, started with a context of 128k tokens"), "{listed}");
    assert!(listed.contains("qwen3:8b (6.0 GB on the graphics card, context 16,384)"), "{listed}");
    assert!(listed.contains("Claude Code: Claude Haiku 4.5") && listed.contains("Google Gemini (no key)"), "{listed}");
    w.borrow_mut().told.clear();
    asked.clear();
    set_runs(vec![run_of(id, "claude-code::haiku")]);
    yes("model_switch", json!({ "model": "sonnet" })).await;
    assert_eq!(
        asked.get(0),
        "Switch this chat from Claude Haiku 4.5 (Claude Code) to Claude Sonnet 4.5 (Claude Code)? It answers with it from your next message on."
    );
    assert!(w.borrow().told.iter().any(|e| e["id"] == "chat.model" && e["value"] == "claude-code::sonnet"));
    asked.clear();
    set_runs(vec![run_of(id, "ollama::qwen3:8b")]);
    call("model_switch", json!({ "model": "Claude Haiku 4.5" }), c(), asked.says(false)).await.unwrap();
    assert!(asked.get(0).ends_with("The conversation then goes to Claude Code."), "{}", asked.get(0));
    set_runs(vec![run_of(id, "claude-code::haiku")]);
    assert!(yes("model_switch", json!({ "model": "claude-code::haiku" })).await.contains("already"));
    set_runs(vec![]);

    // Strata: started, stopped, started again; refused while a chat works with it.
    w.borrow_mut().calls.clear();
    asked.clear();
    yes("strata_start", json!({ "model": "Compact", "context": "64k", "thinking": "off" })).await;
    let want = "Start Compact in Strata (context 64k, thinking Off)? It loads into the graphics card's memory, in place of Balanced, which stops";
    assert!(asked.get(0).starts_with(want), "{}", asked.get(0));
    assert!(called("POST", "/api/strata/use", &|b| b["id"] == "Compact" && b["force"] == true));
    assert!(read_settings().ai.strata_ctx == 65536 && read_settings().ai.strata_effort.as_str() == "off");
    let already = yes("strata_start", json!({ "model": "balanced" })).await;
    assert!(already.contains("serves Balanced already"), "{already}");
    let mut busy = crate::store::new_chat();
    busy.title = "[TEST] busy".into();
    crate::store::write_chat(&busy).unwrap();
    set_runs(vec![run_of(&busy.id, "strata::Balanced")]);
    let who = r#"working with Strata's model right now \("\[TEST\] busy"\).*cut it off"#;
    refused("strata_stop while a chat works with it", "strata_stop", json!({}), who).await;
    refused("strata_start while a chat works", "strata_start", json!({ "model": "Compact" }), "cut it off").await;
    refused("strata_restart while a chat works", "strata_restart", json!({}), "cut it off").await;
    asked.clear();
    w.borrow_mut().calls.clear();
    yes("strata_stop", json!({ "even_if_working": true })).await;
    let q = asked.get(0);
    assert!(q.starts_with("Stop Balanced in Strata? That frees the graphics card's memory"), "{q}");
    assert!(q.ends_with("\"[TEST] busy\" is working with it right now and would be cut off."), "{q}");
    assert!(called("POST", "/api/strata/stop", &|_| true));
    set_runs(vec![run_of(id, "strata::Balanced")]);
    refused("cutting off this very chat", "strata_stop", json!({}), "this very chat").await;
    set_runs(vec![]);
    w.borrow_mut().calls.clear();
    yes("strata_restart", json!({ "context": "128k" })).await;
    assert!(called("POST", "/api/strata/restart", &|_| true) && read_settings().ai.strata_ctx == 131072);
    let now = |f: &dyn Fn(&mut Value)| {
        let mut w = w.borrow_mut();
        let v = w.answers.get_mut("GET /api/strata/now").unwrap();
        f(v);
    };
    now(&|v| v["job"] = json!({ "model": "Compact", "phase": "running", "line": "Loading", "error": "" }));
    refused("while Strata starts one", "strata_start", json!({ "model": "Compact" }), "busy starting Compact").await;
    now(&|v| {
        v["job"] = Value::Null;
        v["managed"] = json!(false);
    });
    refused("strata on another computer", "strata_start", json!({ "model": "Compact" }), "another computer").await;
    w.borrow_mut().ollama = None;
    w.borrow_mut().calls.clear();
    asked.clear();
    yes("ollama_start", json!({})).await;
    assert!(asked.get(0).starts_with("Start Ollama") && called("POST", "/api/ollama/start", &|_| true));
}
