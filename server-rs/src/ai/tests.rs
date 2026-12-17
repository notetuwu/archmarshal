// Asking models on a stand-in server (fake.rs): the words reach `on_text` as they come, a stop ends the request at
// once, and what the server is sent about thinking.
use super::fake::{SAID, fake_models};
use super::*;
use crate::shared::network::ModelPlace;
use std::cell::RefCell;

fn provider(kind: ProviderKind, url: &str, place: ModelPlace) -> Provider {
    let base_url = if kind == ProviderKind::Openai { format!("{url}/v1") } else { url.to_string() };
    Provider { id: "x".into(), kind, name: "X".into(), base_url, place, ..Default::default() }
}
fn hi() -> Vec<ModelMessage> {
    vec![ModelMessage { role: ModelRole::User, content: "hi".into(), ..Default::default() }]
}

#[test]
fn words_come_as_they_are_written() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = fake_models().await;
        f.pause.set(60);
        for kind in [ProviderKind::Ollama, ProviderKind::Openai] {
            let came = Rc::new(RefCell::new(Vec::<(i64, String)>::new()));
            let c = came.clone();
            let mut a = Ask::plain(provider(kind, &f.url(), ModelPlace::Network), "qwen3:1.7b", hi(), Signal::new());
            a.on_text = Rc::new(move |t| c.borrow_mut().push((js::now(), t.to_string())));
            let start = js::now();
            let got = ask_model(a).await.unwrap();
            assert_eq!(js::trim(&got.text), SAID);
            let came = came.borrow();
            assert_eq!(came.len(), 5, "a word at a time");
            assert!(came[0].0 - start < came[4].0 - start - 150, "the first word came before the last was written");
        }
    });
}

#[test]
fn a_stop_ends_the_request_at_once() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = fake_models().await;
        f.pause.set(150);
        for kind in [ProviderKind::Ollama, ProviderKind::Openai] {
            f.cut.set(false);
            let signal = Signal::new();
            let s = signal.clone();
            let mut a = Ask::plain(provider(kind, &f.url(), ModelPlace::Network), "m", hi(), signal);
            a.on_text = Rc::new(move |_| s.abort("Stopped by the test"));
            let start = js::now();
            let e = ask_model(a).await.unwrap_err();
            assert!(e.aborted(), "{e:?}");
            assert!(js::now() - start < 300, "no waiting for the rest");
            sleep(400).await;
            assert!(f.cut.get(), "the server saw the request go");
        }
    });
}

#[test]
fn what_the_server_is_told_about_thinking() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = fake_models().await;
        let last = || f.asked.borrow().last().cloned().unwrap();
        let ask = |kind, place, no_think: bool| {
            let mut a = Ask::plain(provider(kind, &f.url(), place), "m", hi(), Signal::new());
            a.no_think = no_think;
            a.most = Some(8);
            ask_model(a)
        };
        ask(ProviderKind::Ollama, ModelPlace::Network, false).await.unwrap();
        assert_eq!(last().get("think"), None);
        assert_eq!(last()["options"]["num_ctx"], json!(crate::store::read_settings().ai.num_ctx));
        ask(ProviderKind::Ollama, ModelPlace::Network, true).await.unwrap();
        assert_eq!(last()["think"], json!(false));
        ask(ProviderKind::Openai, ModelPlace::Network, true).await.unwrap();
        assert_eq!(last()["chat_template_kwargs"], json!({ "enable_thinking": false }));
        assert_eq!(last()["max_tokens"], json!(8));
        assert_eq!(last().get("reasoning_effort"), None);
        ask(ProviderKind::Openai, ModelPlace::Online, true).await.unwrap();
        assert_eq!(last().get("chat_template_kwargs"), None, "online services have no such switch");
    });
}

#[test]
fn a_server_that_says_no() {
    let e = http::failure(reqwest::StatusCode::BAD_REQUEST, r#"{"error":{"message":"model does not support tools"}}"#);
    assert!(e.is("NoToolsError"));
    let e = http::failure(reqwest::StatusCode::UNAUTHORIZED, "");
    assert_eq!(e.message, "401 Unauthorized");
    let e = http::failure(reqwest::StatusCode::NOT_FOUND, r#"[{"error":"no such model"}]"#);
    assert_eq!(e.message, "no such model");
}

#[test]
fn own_models_then_claude_then_others_then_google() {
    let _data = crate::store::testing::folder();
    let ai = json!({
        "findLocal": false,
        "keys": { "gemini": "k1", "openai": "k2", "anthropic": "k3" },
        "servers": [{ "id": "pi", "name": "Pi", "baseUrl": "http://192.168.1.50:8080/v1" }]
    });
    crate::store::write_settings(&json!({ "ai": ai, "apps": [] })).unwrap();
    let all = providers();
    let mut out = ModelList::default();
    for id in ["gemini", "openai", "anthropic", "pi", "strata", "ollama"] {
        out.models.push(ModelInfo {
            id: format!("{id}::m"),
            name: "m".into(),
            provider_id: id.into(),
            ..Default::default()
        });
    }
    list::order(&mut out, &all);
    let ids: Vec<&str> = out.models.iter().map(|m| m.provider_id.as_str()).collect();
    assert_eq!(ids, ["ollama", "strata", "pi", "anthropic", "openai", "gemini"]);
}
