// Making room on the graphics card and what apps ask, with a stand-in Ollama (ai/fake.rs) on this computer. Strata and Basalt are
// pointed at an address that isn't this computer's, so it never counts.
use super::*;
use crate::ai::fake::{Fake, fake_models};
use crate::ai::find_model;
use crate::base::*;

async fn set_up() -> Rc<Fake> {
    let f = fake_models().await;
    let ai = json!({ "ollamaUrl": f.url(), "strataUrl": "http://192.168.250.250:1", "findLocal": false,
        "basaltUrl": "http://192.168.250.250:1" });
    crate::store::write_settings(&json!({ "ai": ai })).unwrap();
    f
}

#[test]
fn whats_loaded_and_who_may_load() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = set_up().await;
        let loaded = loaded_local().await;
        assert_eq!(
            loaded,
            [Loaded { provider_id: "ollama".into(), provider: "Ollama".into(), model: "qwen3:1.7b".into() }]
        );
        assert_eq!(provider_at(&format!("{}/", f.url().replace("127.0.0.1", "localhost"))).unwrap().id, "ollama");
        assert!(provider_at("http://127.0.0.1:9").is_none());
        // The one loaded already, and one that isn't on this computer: nothing to do.
        let o = find_model("ollama::qwen3:1.7b").unwrap();
        room_for(&o.provider, "QWEN3:1.7b:latest", true).await.unwrap();
        let s = find_model("strata::m").unwrap();
        room_for(&s.provider, "m", true).await.unwrap();

        let stop = Signal::new();
        ready_request(&json!({ "url": "http://192.168.1.9:11434", "name": "x" }), &stop).await.unwrap();
        let e = ready_request(&json!({ "url": "http://127.0.0.1:9", "name": "x" }), &stop).await.unwrap_err();
        assert_eq!(e.message, "That model isn't one of those set up here.");
        let e = chat_for_app(&json!({ "model": "nowhere::x" }), &stop).await.unwrap_err();
        assert_eq!(e.message, "That model isn't set up here (any more). Pick another.");
    });
}

#[test]
fn another_model_stays_when_nobody_asked() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = set_up().await;
        let o = find_model("ollama::gemma3:1b").unwrap();
        let e = room_for(&o.provider, "gemma3:1b", true).await.unwrap_err();
        assert!(e.is("LocalBusy"));
        assert_eq!(
            e.message,
            "qwen3:1.7b (Ollama) is loaded, and only one model at a time is, so gemma3:1b wasn't loaded."
        );
        let answer = chat_for_app(
            &json!({ "model": "ollama::qwen3:1.7b", "messages": [{ "role": "user", "content": "hi" }] }),
            &Signal::new(),
        )
        .await
        .unwrap();
        assert_eq!(answer["text"], json!(format!("{} ", crate::ai::fake::SAID)));
        assert_eq!(f.chats.get(), 1);
    });
}
