// Checks of the settings table and how a value is said to the model.
use super::never::NEVER;
use super::types::{SettingDef, SettingKind, SettingWhere};
use crate::base::js;
use serde_json::Value;
use std::collections::HashSet;

/// What in Settings (by path) a table entry must never touch: keys, servers, addresses, accounts, mail, apps.
const FORBIDDEN_PATHS: &[&str] = &[
    "ai.keys",
    "ai.servers",
    "ai.ollamaUrl",
    "ai.strataUrl",
    "ai.geminiProject",
    "ai.strataModel",
    "ai.basaltUrl",
    "ai.basaltDir",
    "ai.basaltPacks",
    "ai.basaltLast",
    "mail",
    "apps",
];

/// What's wrong with the table (empty: nothing): an entry that reaches into what NEVER keeps, two with one id.
pub fn table_problems(table: &[SettingDef]) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for s in table {
        if !seen.insert(s.id) {
            out.push(format!("{}: twice", s.id));
        }
        if NEVER.iter().any(|n| n.id == s.id) {
            out.push(format!("{}: is one of NEVER", s.id));
        }
        if let Some(path) = s.path.filter(|p| FORBIDDEN_PATHS.iter().any(|f| p.starts_with(f))) {
            out.push(format!("{}: reaches {path}, which no model may", s.id));
        }
        let said = format!("{} {}", s.id, s.path.unwrap_or(""));
        if re!(r"(?i)key|token|secret|password|sign.?in|account|address|url|grant|approv|kept").is_match(&said) {
            out.push(format!("{}: sounds like something no model may", s.id));
        }
        if s.at == SettingWhere::Server && s.path.is_none_or(str::is_empty) {
            out.push(format!("{}: kept on the server, but says nowhere", s.id));
        }
        if s.kind == SettingKind::Choice && s.choices.as_ref().is_none_or(Vec::is_empty) {
            out.push(format!("{}: a choice of nothing", s.id));
        }
    }
    out
}

/// The value as Settings says it ("128k", "On", "Female voice 1"). None: undefined.
pub fn say_value(s: &SettingDef, v: Option<&Value>) -> String {
    let Some(v) = v.filter(|v| !v.is_null()) else { return "not known".into() };
    match (s.kind, v) {
        (SettingKind::Bool, Value::Bool(b)) => return if *b { "On" } else { "Off" }.into(),
        (SettingKind::Bool, _) => return js::text(v),
        (SettingKind::Installed, Value::Bool(b)) => return if *b { "installed" } else { "not installed" }.into(),
        (SettingKind::Installed, _) => return js::text(v),
        _ => {}
    }
    if let Some((_, word)) = s.choices.iter().flatten().find(|(x, _)| x.is(v)) {
        return word.clone();
    }
    match (s.kind, v) {
        (SettingKind::Text, Value::String(t)) if t.is_empty() => "(empty)".into(),
        (SettingKind::Text, _) => format!("\"{}\"", js::text(v)),
        (SettingKind::Model, Value::String(t)) if t.is_empty() => "none picked".into(),
        (SettingKind::Model, _) => js::text(v),
        (SettingKind::Number, Value::Number(n)) => {
            let unit = s.unit.map_or(String::new(), |u| format!(" {u}"));
            format!("{}{unit}", js::grouped(n.as_f64().unwrap_or(0.0)))
        }
        (_, Value::String(t)) => t.clone(),
        _ => js::json(v),
    }
}
