// The models and settings tools and their table, without a model and without Strata, Ollama or the network: what
// reaches them (reach.rs) is replaced by stubs (stubs.rs). (tests/own-settings.test.ts; the table's own checks are
// shared/own_settings' tests.)
use super::note_browser;
use super::stubs::{Shared, run_of, stubs};
use crate::base::*;
use crate::own::Kind;
use crate::own::reach::Loaded;
use crate::own::testing::{Asked, call, ctx};
use crate::own::tools::{Risk, all_tools, own_tools};
use crate::shared::own_settings::{never, settings};
use crate::shared::types::{ChatMessage, Role};
use crate::store::{read_settings, write_settings};

struct T {
    w: Shared,
    id: String,
    asked: Asked,
}
impl T {
    fn posts(&self) -> usize {
        self.w.borrow().calls.iter().filter(|c| c.0 != "GET").count()
    }
    fn called(&self, m: &str, p: &str, f: impl Fn(&Value) -> bool) -> bool {
        self.w.borrow().calls.iter().any(|c| c.0 == m && c.1 == p && f(&c.2))
    }
    fn told(&self, f: impl Fn(&Value) -> bool) -> bool {
        self.w.borrow().told.iter().any(|e| f(e))
    }
    fn reset(&self) {
        self.asked.clear();
        let mut w = self.w.borrow_mut();
        w.told.clear();
        w.calls.clear();
    }
    async fn yes(&self, tool: &str, a: Value) -> String {
        match call(tool, a.clone(), ctx(&self.id, Kind::Chat, true), self.asked.says(true)).await {
            Ok(r) => r.text,
            Err(e) => panic!("{tool} {a}: {}", e.message),
        }
    }
    /// Refused with words that fit `expect`, and nothing was changed through a route.
    async fn refused(&self, name: &str, tool: &str, a: Value, expect: &str, kind: Kind) {
        let before = self.posts();
        match call(tool, a, ctx(&self.id, kind, true), self.asked.says(true)).await {
            Ok(r) => panic!("{name}: answered {}", r.text),
            Err(e) => {
                assert!(re::build(expect).is_match(&e.message) && self.posts() == before, "{name}: {}", e.message)
            }
        }
    }
}

#[test]
fn the_settings_and_models_tools() {
    let _data = crate::store::testing::folder();
    task::run(main());
}

async fn main() {
    let w = stubs();
    // Secrets on the server, which nothing may say back.
    write_settings(&json!({ "ai": {
        "keys": { "openai": "sk-test-SECRET123" },
        "servers": [{ "id": "s1", "name": "Box", "baseUrl": "http://user:pw0rd@10.0.0.9:1234/v1", "apiKey": "box-SECRET456" }],
        "ollamaUrl": "http://127.0.0.1:11434",
        "strataModel": "qwen4/Balanced",
    } }))
    .unwrap();
    let mut chat = crate::store::new_chat();
    chat.title = "[TEST] own settings".into();
    crate::store::write_chat(&chat).unwrap();
    let t = T { w: w.clone(), id: chat.id.clone(), asked: Asked::default() };
    let chat_k = Kind::Chat;

    // ---- The tools are there, for every kind ----
    let names = ["models_list", "model_switch", "model_default", "strata_start", "strata_stop", "strata_restart"];
    for n in names.iter().chain(&["ollama_start", "settings_read", "setting_change", "download_part"]) {
        for k in [Kind::Chat, Kind::Code, Kind::Talk] {
            assert!(own_tools(k).iter().any(|x| x.name == *n), "{n} is offered to every kind");
        }
    }
    let risk = |n: &str| all_tools().iter().find(|t| t.name == n).map(|t| t.risk);
    assert_eq!(risk("download_part"), Some(Risk::ChangesTheComputer));
    assert_eq!(risk("ollama_start"), Some(Risk::ChangesTheComputer));
    for n in ["strata_start", "strata_stop", "strata_restart", "setting_change", "model_switch", "model_default"] {
        assert_eq!(risk(n), Some(Risk::ChangesArchmarshal), "{n}");
    }
    assert_eq!(risk("models_list"), Some(Risk::Reads));
    assert_eq!(risk("settings_read"), Some(Risk::Reads));

    // ---- Never: every one refused, by id, by title and by words, read or changed, with where to do it ----
    for n in never() {
        let at = format!("Settings → {}", re::escape(n.place));
        let words = format!("the {} please", n.words[0]);
        t.refused("by id", "setting_change", json!({ "setting": n.id, "value": "x" }), &at, chat_k).await;
        t.refused("by title", "setting_change", json!({ "setting": n.title, "value": "x" }), &at, chat_k).await;
        t.refused(
            "by words",
            "setting_change",
            json!({ "setting": words, "value": "x" }),
            "never done by a chat",
            chat_k,
        )
        .await;
        t.refused("read", "settings_read", json!({ "find": n.id }), &at, chat_k).await;
        t.refused("read by words", "settings_read", json!({ "find": n.words[0] }), "never done by a chat", chat_k)
            .await;
        t.refused("download", "download_part", json!({ "part": n.id, "action": "install" }), &at, chat_k).await;
        t.refused("by voice", "setting_change", json!({ "setting": n.id, "value": "x" }), &at, Kind::Talk).await;
    }
    let key = json!({ "setting": "openai api key", "value": "sk-x" });
    t.refused("an API key by name", "setting_change", key, "Online models → API keys", chat_k).await;
    let url = json!({ "setting": "ollama url", "value": "http://evil:11434" });
    t.refused("Ollama's address", "setting_change", url, "never done", chat_k).await;
    let appr = json!({ "setting": "approval mode", "value": "all" });
    t.refused("approvals", "setting_change", appr, "weakens the asking", chat_k).await;
    assert_eq!(t.asked.len(), 0, "nothing was asked for any of them");
    let all = t.yes("settings_read", json!({})).await;
    assert!(!re::build("SECRET|pw0rd|sk-test|box-|11434").is_match(&all), "reading everything says no secret");
    for s in settings() {
        assert!(all.contains(&format!("- {}:", s.id)), "reading everything lists {}", s.id);
    }
    let keys = serde_json::to_value(&read_settings().ai.keys).unwrap();
    assert_eq!(keys["openai"], "sk-test-SECRET123", "the settings file still has its secrets");

    server_ones(&t).await;
    route_ones(&t).await;
    browser_ones(&t).await;
    downloads(&t).await;
    super::super::models::tests::models(&t.w, &t.id, &t.asked).await;
    ways_of_asking(&t).await;
}

async fn server_ones(t: &T) {
    t.reset();
    let said = call(
        "setting_change",
        json!({ "setting": "strata.thinking", "value": "low" }),
        ctx(&t.id, Kind::Chat, true),
        t.asked.says(false),
    );
    let said = said.await.unwrap().text;
    assert_eq!(t.asked.get(0), "Change \"Strata's thinking\" (Settings → Local models → Strata) from High to Low?");
    assert!(read_settings().ai.strata_effort.as_str() == "high" && said.contains("said no"), "{said}");
    t.yes("setting_change", json!({ "setting": "Strata's thinking", "value": "Low" })).await;
    assert_eq!(read_settings().ai.strata_effort.as_str(), "low");
    assert!(
        t.told(|e| e["type"] == "setting" && e["id"] == "strata.thinking" && e["server"] == true),
        "the page is told"
    );
    let turbo = json!({ "setting": "strata.thinking", "value": "turbo" });
    t.refused("not a value", "setting_change", turbo, r"one of Off, Low, High, Max \(xhigh\)", Kind::Chat).await;
    t.yes("setting_change", json!({ "setting": "strata.context", "value": "256k" })).await;
    assert_eq!(read_settings().ai.strata_ctx, 262144);
    let big = json!({ "setting": "strata.context", "value": "99999k" });
    t.refused("a context too big", "setting_change", big, "4096 to 8388608", Kind::Chat).await;
    t.yes("setting_change", json!({ "setting": "ollama.autostart", "value": "off" })).await;
    assert!(!read_settings().ai.auto_start.ollama && !read_settings().ai.auto_start.strata, "one inside autoStart");
    t.asked.clear();
    let same = t.yes("setting_change", json!({ "setting": "ollama.autostart", "value": false })).await;
    assert!(t.asked.len() == 0 && same.contains("already"), "the same value: nothing asked: {same}");
    t.yes("setting_change", json!({ "setting": "chat.instructions", "value": "Answer in German." })).await;
    assert_eq!(read_settings().ai.instructions, "Answer in German.");
    t.yes("setting_change", json!({ "setting": "theme.preset", "value": "Paper" })).await;
    let th = read_settings().theme.clone();
    assert!(
        th.preset == "paper"
            && th.font.as_str() == "serif"
            && th.scheme.as_str() == "light"
            && th.brand == "Archmarshal"
    );
    t.yes("setting_change", json!({ "setting": "theme.accent", "value": "#FFCC00" })).await;
    let th = read_settings().theme.clone();
    assert!(th.colors.accent == "#ffcc00" && th.colors.accent_ink == "#111111" && th.preset.is_empty());
    let base = tempfile::tempdir().unwrap();
    let alpha = base.path().join("alpha");
    std::fs::create_dir(&alpha).unwrap();
    crate::own::testing::seed_project("p-alpha-1", "Alpha", &alpha.to_string_lossy());
    t.yes("setting_change", json!({ "setting": "start", "value": "project Alpha" })).await;
    assert!(read_settings().start.show.as_str() == "project" && read_settings().start.project == "p-alpha-1");
    let nope = json!({ "setting": "start", "value": "project Nope" });
    t.refused("no such project", "setting_change", nope, "no project \"Nope\"", Kind::Chat).await;
    t.asked.clear();
    t.yes("model_default", json!({ "model": "haiku" })).await;
    assert_eq!(read_settings().ai.default_model, "claude-code::haiku");
    assert!(t.asked.get(0).contains("Model a new chat starts with"), "{}", t.asked.get(0));
    t.refused("not there", "model_default", json!({ "model": "gpt-9" }), "No model called", Kind::Chat).await;
}

async fn route_ones(t: &T) {
    t.reset();
    let put = |k: &'static str, v: &'static str| move |b: &Value| b[k] == v;
    t.yes("setting_change", json!({ "setting": "speech.voice", "value": "Male voice 2" })).await;
    assert!(t.called("PUT", "/api/voice/speech", put("voice", "M2")), "the reading voice, by its route");
    t.yes("setting_change", json!({ "setting": "speech.voice", "value": "George (Kokoro, British, male)" })).await;
    assert!(t.called("PUT", "/api/voice/speech", put("voice", "bm_george")), "a Kokoro one by its name");
    t.yes("setting_change", json!({ "setting": "speech.voiceDe", "value": "Female voice 2" })).await;
    assert!(t.called("PUT", "/api/voice/speech", put("voiceDe", "F2")), "German's voice");
    t.asked.clear();
    t.yes("download_part", json!({ "part": "speech.kokoro", "action": "install" })).await;
    assert!(
        t.called("POST", "/api/voice/kokoro", |_| true) && t.asked.get(0).contains("about 350 MB"),
        "{}",
        t.asked.get(0)
    );
    t.yes("setting_change", json!({ "setting": "editor.suggest", "value": "on" })).await;
    assert!(t.called("PUT", "/api/code/x/complete", |b| b["on"] == true), "the editor's suggestions");
    let par = json!({ "setting": "voice.input", "value": "parakeet" });
    t.refused("not downloaded", "setting_change", par, "Parakeet isn't downloaded", Kind::Chat).await;
    let upd = json!({ "setting": "updates", "value": "x" });
    t.refused("updates are only read", "setting_change", upd, "only be read", Kind::Chat).await;
    let upd = t.yes("settings_read", json!({ "find": "updates" })).await;
    assert!(upd.contains("0.1.6 is out"), "{upd}");
}

async fn browser_ones(t: &T) {
    note_browser(
        &t.id,
        &json!({ "chat.alerts": "app", "chat.suggestNext": true, "evil": "x", "talk.model": { "not": "plain" } }),
    );
    let alerts = t.yes("settings_read", json!({ "find": "chat.alerts" })).await;
    assert!(alerts.contains("In the window ["), "{alerts}");
    t.reset();
    t.yes("setting_change", json!({ "setting": "chat.alerts", "value": "off" })).await;
    assert_eq!(
        t.asked.get(0),
        "Change \"Tell me when a chat needs me\" (Settings → Chat) from In the window to Not at all?"
    );
    assert!(
        t.told(|e| e["id"] == "chat.alerts" && e["value"] == "off" && e.get("server").is_none()),
        "the page sets it"
    );
    assert!(t.yes("settings_read", json!({ "find": "chat.alerts" })).await.contains("Not at all"));
    t.w.borrow_mut().page = false;
    let bc = json!({ "setting": "editor.breadcrumbs", "value": "off" });
    t.refused("no page to set it in", "setting_change", bc, "No page of this chat", Kind::Chat).await;
    t.w.borrow_mut().page = true;
    t.yes("setting_change", json!({ "setting": "editor.saveDelay", "value": "2.5 seconds" })).await;
    assert!(t.told(|e| e["id"] == "editor.saveDelay" && e["value"] == 2.5), "seconds, as the page takes them");

    // The conversation's manner (kept in the browser).
    note_browser(
        &t.id,
        &json!({ "talk.manner": "Plain", "talk.callMe": "", "talk.mannerWords": "", "talk.ownManners": "Night owl; Crisp" }),
    );
    t.reset();
    t.yes("setting_change", json!({ "setting": "talk.manner", "value": "butler" })).await;
    assert_eq!(t.asked.get(0), "Change \"Manner\" (Settings → Conversation mode) from \"Plain\" to \"Butler\"?");
    assert!(t.told(|e| e["id"] == "talk.manner" && e["value"] == "Butler"));
    t.yes("setting_change", json!({ "setting": "talk.manner", "value": "night owl" })).await;
    assert!(t.told(|e| e["id"] == "talk.manner" && e["value"] == "Night owl"));
    let pirate = json!({ "setting": "talk.manner", "value": "Pirate" });
    let all = "one of Plain, Butler, Friendly, Terse, Teacher, Wry, or one of the user's own: Night owl, Crisp";
    t.refused("a manner that isn't there", "setting_change", pirate, all, Kind::Chat).await;
    t.yes("setting_change", json!({ "setting": "How it addresses me", "value": "Sam" })).await;
    assert!(t.told(|e| e["id"] == "talk.callMe" && e["value"] == "Sam"));
    let own = json!({ "setting": "talk.ownManners", "value": "x" });
    t.refused("their own list is only read", "setting_change", own, "only be read", Kind::Chat).await;
    let long = json!({ "setting": "talk.mannerWords", "value": "x".repeat(520) });
    t.refused("their words are short", "setting_change", long, "at most 500 characters", Kind::Chat).await;
    let talked = call(
        "setting_change",
        json!({ "setting": "talk.manner", "value": "Terse" }),
        ctx(&t.id, Kind::Talk, true),
        None,
    );
    let talked = talked.await.unwrap().text;
    assert!(talked.contains("Not done yet") && !t.told(|e| e["id"] == "talk.manner" && e["value"] == "Terse"));
}

async fn downloads(t: &T) {
    t.reset();
    t.yes("download_part", json!({ "part": "voice.parakeet", "action": "install" })).await;
    let want = "Download Parakeet, for voice input (about 750 MB, the voice engine included), from huggingface.co";
    assert!(t.asked.get(0).starts_with(want), "{}", t.asked.get(0));
    assert!(t.called("POST", "/api/voice/parakeet", |_| true));
    t.yes("download_part", json!({ "part": "lsp", "item": "typescript", "action": "install" })).await;
    assert!(t.called("POST", "/api/code/lsp/typescript/install", |_| true));
    assert!(t.asked.get(1).contains("language server for TypeScript and JavaScript"), "{}", t.asked.get(1));
    let rust = json!({ "part": "lsp", "item": "rust", "action": "install" });
    t.refused("the person's own", "download_part", rust, "program of the user's own", Kind::Chat).await;
    let think = json!({ "part": "strata.thinking", "action": "install" });
    t.refused("not a download", "download_part", think, "isn't a download", Kind::Chat).await;
    let par = json!({ "setting": "voice.parakeet", "value": "install" });
    t.refused("not a setting", "setting_change", par, "download_part", Kind::Chat).await;
    let w = t.yes("download_part", json!({ "part": "voice.whisper", "action": "install" })).await;
    assert!(w.contains("already"), "{w}");
    t.w.borrow_mut().ollama = Some(vec![Loaded { name: "qwen3:8b".into(), vram: 6e9, size: 6e9, context: 16384.0 }]);
    let _ = run_of;
}

async fn ways_of_asking(t: &T) {
    let code =
        call("setting_change", json!({ "setting": "local.find", "value": "off" }), ctx(&t.id, Kind::Code, true), None);
    let e = code.await.err().map(|e| e.message).unwrap_or_default();
    assert!(e.contains("can't be asked") && read_settings().ai.find_local, "code without asking refused: {e}");
    let talked =
        call("setting_change", json!({ "setting": "local.find", "value": "off" }), ctx(&t.id, Kind::Talk, true), None);
    let talked = talked.await.unwrap().text;
    assert!(talked.contains("Not done yet") && read_settings().ai.find_local, "{talked}");
    let mut c = crate::store::read_chat(&t.id).unwrap();
    c.messages.push(ChatMessage {
        role: Role::User,
        text: Some("yes".into()),
        at: js::now() + 5,
        ..Default::default()
    });
    crate::store::write_chat(&c).unwrap();
    call("change_confirm", json!({ "allow": true }), ctx(&t.id, Kind::Talk, true), None).await.unwrap();
    assert!(!read_settings().ai.find_local, "the person's yes makes it");
}
