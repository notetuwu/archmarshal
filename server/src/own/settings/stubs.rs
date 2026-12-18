// For the settings' and models' tests: what reach.rs reaches, replaced by stubs that answer as the routes would and
// write down what was asked of them.
use crate::base::*;
use crate::own::reach::{Loaded, Reach, RouteAnswer, set_reach};
use crate::shared::network::ModelPlace;
use crate::shared::projects::{ChatRun, RunState};
use crate::shared::types::{ChatEvent, ModelInfo, ModelList, Source, SourceGroup};
use std::cell::RefCell;
use std::collections::HashMap;

#[derive(Default)]
pub struct World {
    /// (method, path, body)
    pub calls: Vec<(String, String, Value)>,
    pub told: Vec<Value>,
    pub page: bool,
    pub ollama: Option<Vec<Loaded>>,
    pub runs: Vec<ChatRun>,
    pub answers: HashMap<String, Value>,
}
pub type Shared = Rc<RefCell<World>>;

fn info(pid: &str, provider: &str, id: &str, name: &str) -> ModelInfo {
    let here = pid == "strata" || pid == "ollama";
    ModelInfo {
        id: format!("{pid}::{id}"),
        name: name.into(),
        provider: provider.into(),
        provider_id: pid.into(),
        local: here,
        place: if here { ModelPlace::Here } else { ModelPlace::Online },
        ..Default::default()
    }
}
pub fn run_of(chat_id: &str, model: &str) -> ChatRun {
    ChatRun {
        chat_id: chat_id.into(),
        state: RunState::Working,
        since: 1,
        model: Some(model.into()),
        ..Default::default()
    }
}

pub fn stubs() -> Shared {
    let w: Shared = Rc::new(RefCell::new(World { page: true, ..Default::default() }));
    let answers = [
        (
            "GET /api/strata/now",
            json!({ "running": true, "serving": ["Balanced"], "busy": false, "stopsAt": 0, "managed": true, "job": null }),
        ),
        (
            "GET /api/voice",
            json!({ "engine": "whisper", "chosen": "whisper", "available": true, "voiceEngine": { "installed": false, "size": 100e6 }, "whisper": { "installed": true, "size": 150e6 }, "parakeet": { "installed": false, "size": 650e6 } }),
        ),
        (
            "GET /api/voice/speech",
            json!({ "installed": true, "size": 400e6, "voice": "F1", "voiceDe": "F1", "rate": 1, "auto": false, "kokoro": { "installed": false, "size": 350e6 }, "voiceEngine": { "installed": true, "size": 100e6 } }),
        ),
        (
            "GET /api/code/x/complete",
            json!({ "settings": { "on": false, "model": "", "delay": 400, "size": "lines", "wake": false } }),
        ),
        (
            "GET /api/code/lsp",
            json!({ "servers": [
            { "id": "typescript", "name": "TypeScript and JavaScript", "exts": ["ts", "js"], "source": "download", "ready": false },
            { "id": "rust", "name": "Rust", "exts": ["rs"], "source": "path", "ready": false },
        ], "npm": true }),
        ),
        (
            "GET /api/update",
            json!({ "version": "0.1.5", "packaged": false, "mode": "manual", "info": { "current": "0.1.5", "latest": "0.1.6", "newer": true }, "error": "", "auto": true }),
        ),
        ("POST /api/strata/restart", json!({ "ok": true, "model": "Balanced" })),
    ];
    w.borrow_mut().answers = answers.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
    let (w1, w2, w3, w4) = (w.clone(), w.clone(), w.clone(), w.clone());
    set_reach(Reach {
        route: Rc::new(move |m, p, body| {
            let w = w1.clone();
            let (m, p) = (m.to_string(), p.to_string());
            Box::pin(async move {
                let mut w = w.borrow_mut();
                w.calls.push((m.clone(), p.clone(), body.unwrap_or(Value::Null)));
                let a = w.answers.get(&format!("{m} {p}")).cloned();
                let status = if m == "GET" && a.is_none() { 404 } else { 200 };
                Ok(RouteAnswer { status, body: a.unwrap_or_else(|| json!({ "ok": true })) })
            })
        }),
        tell_page: Rc::new(move |_c, ev: ChatEvent| {
            let mut w = w2.borrow_mut();
            if w.page {
                w.told.push(serde_json::to_value(&ev).unwrap());
            }
            w.page
        }),
        models: Rc::new(|| {
            Box::pin(async {
                let mut b = info("strata", "Strata", "Balanced", "Balanced");
                b.running = Some(true);
                let mut c = info("strata", "Strata", "Compact", "Compact");
                c.starts = Some(true);
                ModelList {
                    models: vec![
                        b,
                        c,
                        info("ollama", "Ollama", "qwen3:8b", "qwen3:8b"),
                        info("claude-code", "Claude Code", "haiku", "Claude Haiku 4.5"),
                        info("claude-code", "Claude Code", "sonnet", "Claude Sonnet 4.5"),
                        info("anthropic", "Anthropic", "claude-haiku-4-5", "Claude Haiku 4.5"),
                    ],
                    sources: vec![Source {
                        id: "gemini".into(),
                        name: "Google Gemini".into(),
                        group: SourceGroup::Cloud,
                        note: "no key".into(),
                        ..Default::default()
                    }],
                }
            })
        }),
        runs: Rc::new(move || w3.borrow().runs.clone()),
        ollama_loaded: Rc::new(move || {
            let l = w4.borrow().ollama.clone();
            Box::pin(async move { l })
        }),
        strata_context: Rc::new(|| Box::pin(async { 131072.0 })),
    });
    w
}
