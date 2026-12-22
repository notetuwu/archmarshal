// Settings, kept in settings.json and read once (then from memory). API keys stay there and never go to the page:
// the page gets settings_view, with only the end of each key.
use super::clean::clean;
use super::paths::settings_file;
use crate::base::{Res, files, js};
use crate::shared::types::*;
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::rc::Rc;

thread_local! {
    static CACHE: RefCell<Option<Rc<Settings>>> = const { RefCell::new(None) };
}
/// Forgets what was read (a test's data folder came or went).
pub(super) fn forget() {
    CACHE.set(None);
}

pub fn read_settings() -> Rc<Settings> {
    if let Some(s) = CACHE.with_borrow(|c| c.clone()) {
        return s;
    }
    let raw = std::fs::read(settings_file()).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let s = Rc::new(clean(&raw.unwrap_or_else(|| Value::Object(Map::new()))));
    CACHE.set(Some(s.clone()));
    s
}

fn object(v: Option<&Value>) -> Map<String, Value> {
    v.and_then(Value::as_object).cloned().unwrap_or_default()
}
/// `{...a, ...b}` for what are objects.
fn merged(a: Map<String, Value>, b: Option<&Value>) -> Value {
    let mut a = a;
    for (k, v) in object(b) {
        a.insert(k, v);
    }
    Value::Object(a)
}

/// Saves a change from the page. Keys: a server sent without one keeps the key it had; a cloud key is only changed
/// when it's sent ("" removes it).
pub fn write_settings(patch: &Value) -> Res<Rc<Settings>> {
    let now = read_settings();
    let was = serde_json::to_value(&*now)?;
    let part = |k: &str| object(was.get(k));
    let p_ai = patch.get("ai");
    let mut ai = match merged(part("ai"), p_ai) {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    if let Some(servers) = p_ai.and_then(|a| a.get("servers")).and_then(Value::as_array) {
        let list = servers.iter().map(|p| {
            let mut s = object(Some(p));
            let key = match p.get("apiKey") {
                Some(Value::String(k)) => Some(k.clone()),
                _ => {
                    let id = p.get("id");
                    now.ai
                        .servers
                        .iter()
                        .find(|x| id.and_then(Value::as_str) == Some(x.id.as_str()))
                        .and_then(|x| x.api_key.clone())
                }
            };
            match key {
                Some(k) => s.insert("apiKey".into(), Value::String(k)),
                None => s.remove("apiKey"),
            };
            Value::Object(s)
        });
        ai.insert("servers".into(), Value::Array(list.collect()));
    }
    let mut keys = object(was.get("ai").and_then(|a| a.get("keys")));
    for id in CLOUD_IDS {
        if let Some(Value::String(k)) = p_ai.and_then(|a| a.get("keys")).and_then(|k| k.get(id.as_str())) {
            keys.insert(id.as_str().into(), Value::String(k.clone()));
        }
    }
    ai.insert("keys".into(), Value::Object(keys));
    let p_mail = patch.get("mail");
    let mut mail = match merged(part("mail"), p_mail) {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    let signatures =
        merged(object(was.get("mail").and_then(|m| m.get("signatures"))), p_mail.and_then(|m| m.get("signatures")));
    mail.insert("signatures".into(), signatures);
    let apps = patch.get("apps").filter(|a| a.is_array()).cloned().unwrap_or_else(|| was["apps"].clone());
    let theme = patch.get("theme").filter(|t| js::truthy(t)).cloned().unwrap_or_else(|| was["theme"].clone());
    // (An app's icon is picked one at a time: the others stay. "" takes one away.)
    let p_side = patch.get("side");
    let icons = merged(object(was.get("side").and_then(|s| s.get("icons"))), p_side.and_then(|s| s.get("icons")));
    let mut side = object(Some(&merged(part("side"), p_side)));
    side.insert("icons".into(), icons);
    let whole = serde_json::json!({
        "ai": ai,
        "apps": apps,
        "games": merged(part("games"), patch.get("games")),
        "mail": mail,
        "theme": theme,
        "start": merged(part("start"), patch.get("start")),
        "side": side,
    });
    let s = Rc::new(clean(&whole));
    CACHE.set(Some(s.clone()));
    files::write_private(&settings_file(), &serde_json::to_string_pretty(&*s)?)?;
    Ok(s)
}

fn hint(key: Option<&String>) -> String {
    key.filter(|k| !k.is_empty()).map_or(String::new(), |k| format!("…{}", js::from(k, -4)))
}
pub fn settings_view(s: &Settings) -> SettingsView {
    let a = &s.ai;
    SettingsView {
        ai: AiView {
            ollama_url: a.ollama_url.clone(),
            strata_url: a.strata_url.clone(),
            strata_model: a.strata_model.clone(),
            strata_ctx: a.strata_ctx,
            strata_effort: a.strata_effort,
            code_effort: a.code_effort,
            strata_idle: a.strata_idle,
            strata_rate: a.strata_rate,
            basalt_url: a.basalt_url.clone(),
            basalt_dir: a.basalt_dir.clone(),
            basalt_packs: a.basalt_packs.clone(),
            basalt_last: a.basalt_last.clone(),
            basalt_ctx: a.basalt_ctx,
            basalt_ram: a.basalt_ram,
            basalt_vision: a.basalt_vision,
            basalt_effort: a.basalt_effort,
            basalt_code_effort: a.basalt_code_effort,
            basalt_think_limit: a.basalt_think_limit,
            basalt_idle: a.basalt_idle,
            auto_start: a.auto_start,
            find_local: a.find_local,
            servers: a
                .servers
                .iter()
                .map(|p| ServerView {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    base_url: p.base_url.clone(),
                    kind: p.kind,
                    own: p.own,
                    key_hint: hint(p.api_key.as_ref()),
                })
                .collect(),
            keys: CLOUD_IDS
                .iter()
                .map(|id| {
                    let k = a.keys.get(id);
                    (*id, KeyView { set: k.is_some_and(|k| !k.is_empty()), hint: hint(k) })
                })
                .collect(),
            default_model: a.default_model.clone(),
            local_helpers: a.local_helpers,
            num_ctx: a.num_ctx,
            claude_window: a.claude_window,
            instructions: a.instructions.clone(),
            gemini_project: a.gemini_project.clone(),
        },
        apps: s.apps.clone(),
        games: s.games.clone(),
        mail: s.mail.clone(),
        theme: s.theme.clone(),
        start: s.start.clone(),
        side: s.side.clone(),
    }
}
