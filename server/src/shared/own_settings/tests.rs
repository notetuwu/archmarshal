// tests/own-settings.test.ts, the part about the table itself: no problems, the guard sees what it should, every
// entry of Settings' search accounted for, the browser-kept ones; and how values are said.
use super::*;
use serde_json::json;

#[test]
fn the_table_has_no_problems() {
    assert_eq!(table_problems(settings()), Vec::<String>::new());
    let mut bad = settings().to_vec();
    bad.push(SettingDef {
        id: "x.key",
        title: "x",
        place: "x",
        index: "x",
        at: SettingWhere::Server,
        path: Some("ai.keys.openai"),
        kind: SettingKind::Text,
        risk: Risk::Archmarshal,
        ..Default::default()
    });
    bad.push(SettingDef { id: "keys", ..settings()[0].clone() });
    let bad = table_problems(&bad);
    assert!(bad.iter().any(|p| p.contains("ai.keys")) && bad.iter().any(|p| p.contains("keys: is one of NEVER")));
    let with = |id, path| table_problems(&[SettingDef { id, path: Some(path), ..settings()[0].clone() }]);
    assert!(!with("o", "ai.ollamaUrl").is_empty(), "an address");
    assert!(!with("a", "apps").is_empty(), "the apps' grants");
    assert_eq!(table_problems(&[settings()[0].clone(), settings()[0].clone()]), ["ollama.autostart: twice"]);
}

#[test]
fn every_entry_of_settings_search_is_accounted_for() {
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/Settings/search-index.ts");
    let src = std::fs::read_to_string(file).expect("Settings' search");
    let start = src.find("const INDEX").expect("INDEX");
    let end = start + src[start..].find("];").expect("its end");
    let index: Vec<&str> = re!(r#"title: "([^"]+)""#)
        .captures_iter(&src[start..end])
        .map(|c| c.get(1).map_or("", |m| m.as_str()))
        .collect();
    assert!(index.len() > 20, "Settings' search was read: {}", index.len());
    for t in &index {
        let here = settings().iter().any(|s| s.index == *t)
            || never().iter().any(|n| n.index == Some(*t))
            || left_out().iter().any(|l| l.index == *t);
        assert!(here, "Settings' \"{t}\" is accounted for");
    }
    for s in settings() {
        assert!(index.contains(&s.index), "{} belongs under an entry of Settings' search: {}", s.id, s.index);
    }
    assert_eq!(browser_ids().len(), 20, "{}", browser_ids().join(","));
}

#[test]
fn the_table_as_typescript_has_it() {
    let ids: Vec<&str> = settings().iter().map(|s| s.id).collect();
    assert_eq!(ids.len(), 61);
    assert_eq!(&ids[..2], ["ollama.autostart", "strata.autostart"]);
    assert_eq!(ids[ids.len() - 1], "updates.auto");
    let manner = settings().iter().find(|s| s.id == "talk.manner").map(|s| s.about.as_str()).unwrap_or("");
    assert!(
        manner.starts_with("How conversation mode sounds: its tone, wit and brevity, never what it may do. One of")
    );
    let lang = settings().iter().find(|s| s.id == "app.language").and_then(|s| s.choices.clone());
    assert_eq!(lang, Some(vec![(Choice::Str("en"), "English".to_string())]));
    let updates = serde_json::to_value(settings().last()).unwrap_or_default();
    assert_eq!(updates["where"], "route");
    let info = serde_json::to_value(&settings()[ids.len() - 2]).unwrap_or_default();
    assert_eq!(info["readOnly"], true);
    let ctx = serde_json::to_value(&settings()[2]).unwrap_or_default();
    assert_eq!(ctx["choices"][0], json!([32768, "32k"]));
    assert_eq!(ctx["min"], json!(4096));
}

#[test]
fn values_said_as_settings_says_them() {
    let by = |id: &str| settings().iter().find(|s| s.id == id).cloned().unwrap_or_default();
    let say = |id: &str, v: Value| say_value(&by(id), Some(&v));
    use serde_json::Value;
    assert_eq!(say_value(&by("strata.context"), None), "not known");
    assert_eq!(say("strata.context", Value::Null), "not known");
    assert_eq!(say("strata.context", json!(131072)), "128k");
    assert_eq!(say("strata.context", json!(100000)), "100,000 tokens");
    assert_eq!(say("ollama.autostart", json!(true)), "On");
    assert_eq!(say("ollama.autostart", json!("x")), "x");
    assert_eq!(say("voice.ultra", json!(false)), "not installed");
    assert_eq!(say("speech.voiceDe", json!("F2")), "Female voice 2");
    assert_eq!(say("speech.rate", json!(0.85)), "Slower");
    assert_eq!(say("chat.instructions", json!("")), "(empty)");
    assert_eq!(say("chat.instructions", json!("be brief")), "\"be brief\"");
    assert_eq!(say("chat.defaultModel", json!("")), "none picked");
    assert_eq!(say("editor.saveDelay", json!(1.5)), "1.5 seconds");
    assert_eq!(say("updates", json!({"version": "1"})), r#"{"version":"1"}"#);
    let n = &never()[0];
    assert_eq!(
        never_answer(n),
        "That is never done by a chat (keys are secrets). The user can do it themselves in Settings → Online models → API keys."
    );
}
