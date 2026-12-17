// What a model says for a setting, made a value, and a value said in plain words.
use super::browser::{browser_of, text};
pub use super::say::{allowed, same_value, say, say_start};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::models::{chat_model, pick_model};
use crate::own::tools::refused;
use crate::projects::project_list;
use crate::shared::manner::MANNERS;
use crate::shared::own_settings::*;

const BOOL: &[(&str, bool)] = &[
    ("on", true),
    ("off", false),
    ("yes", true),
    ("no", false),
    ("true", true),
    ("false", false),
    ("1", true),
    ("0", false),
    ("enabled", true),
    ("disabled", false),
    ("enable", true),
    ("disable", false),
];
const INSTALLED: &[(&str, bool)] = &[
    ("installed", true),
    ("install", true),
    ("download", true),
    ("yes", true),
    ("true", true),
    ("removed", false),
    ("remove", false),
    ("uninstall", false),
    ("delete", false),
    ("no", false),
    ("false", false),
];
fn lookup(t: &[(&str, bool)], k: &str) -> Option<bool> {
    t.iter().find(|x| x.0 == k).map(|x| x.1)
}
/// A number as JavaScript keeps it (3, not 3.0).
pub fn num_value(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 { json!(n as i64) } else { json!(n) }
}
pub fn choice_value(c: &Choice) -> Value {
    match c {
        Choice::Str(s) => Value::String(s.to_string()),
        Choice::Num(n) => num_value(*n),
    }
}
pub fn choice_text(c: &Choice) -> String {
    match c {
        Choice::Str(s) => s.to_string(),
        Choice::Num(n) => js::num(*n),
    }
}
pub fn most(s: &SettingDef) -> String {
    s.most.map_or_else(|| "undefined".into(), |m| m.to_string())
}

pub async fn value_of(s: &SettingDef, raw: Option<&Value>, ctx: &OwnContext) -> Res<Value> {
    let said = text(raw, s.most.filter(|m| *m != 0).map_or(300, |m| m as usize + 50));
    let low = said.to_lowercase();
    let bad = |why: String| -> Res<Value> {
        Err(refused(format!("\"{}\" isn't a value for \"{}\": {why}", js::cut(&said, 80), s.title)))
    };
    match s.kind {
        SettingKind::Bool | SettingKind::Installed => {
            let v = match raw {
                Some(Value::Bool(b)) => Some(*b),
                _ if s.kind == SettingKind::Bool => lookup(BOOL, &low),
                _ => lookup(INSTALLED, &low),
            };
            match v {
                Some(v) => Ok(Value::Bool(v)),
                None if s.kind == SettingKind::Bool => bad("say on or off.".into()),
                None => bad("say install or remove.".into()),
            }
        }
        SettingKind::Model => {
            if low.is_empty() || low == "none" || low == "default" || low == "the chat's own" {
                return Ok(Value::String(String::new()));
            }
            let m = pick_model(Some(&Value::String(said.clone())), &chat_model(&ctx.chat_id), None).await?;
            Ok(Value::String(m.id))
        }
        SettingKind::Choice => {
            let cs = s.choices.as_deref().unwrap_or_default();
            let exact = cs.iter().find(|(v, l)| choice_text(v).to_lowercase() == low || l.to_lowercase() == low);
            let some: Vec<_> = cs
                .iter()
                .filter(|(v, l)| !low.is_empty() && format!("{} {l}", choice_text(v)).to_lowercase().contains(&low))
                .collect();
            match exact.or(if some.len() == 1 { Some(some[0]) } else { None }) {
                Some((v, _)) => Ok(choice_value(v)),
                None => bad(format!("it's one of {}.", allowed(s))),
            }
        }
        SettingKind::Number => number_of(s, &low, bad),
        SettingKind::Text => text_of(s, &said, &low, ctx, bad),
        SettingKind::Info => bad("it can only be read.".into()),
    }
}

fn number_of(s: &SettingDef, low: &str, bad: impl Fn(String) -> Res<Value>) -> Res<Value> {
    if let Some((v, _)) = s.choices.iter().flatten().find(|(_, l)| l.to_lowercase() == low) {
        return Ok(choice_value(v));
    }
    let t = re!(r"[\s,_]").replace_all(low, "").into_owned();
    let t = match s.unit.filter(|u| !u.is_empty()) {
        Some(u) => t.strip_suffix(u).unwrap_or(&t).to_string(),
        None => t.strip_suffix('~').unwrap_or(&t).to_string(),
    };
    let t = re!(r"(tokens?|seconds?|s|ms|px|%)$").replace(&t, "").into_owned();
    let unit = s.unit.map_or(String::new(), |u| format!(" {u}"));
    let Some(m) = re!(r"^(\d+(?:\.\d+)?)(k|m)?$").captures(&t) else {
        return bad(format!("say a number{}.", s.unit.map_or(String::new(), |u| format!(" of {u}"))));
    };
    let k = match m.get(2).map(|x| x.as_str()) {
        Some("m") => 1_048_576.0,
        Some("k") => 1024.0,
        _ => 1.0,
    };
    let v = m[1].parse::<f64>().unwrap_or(0.0) * k;
    let (min, max) = (s.min.unwrap_or(f64::NAN), s.max.unwrap_or(f64::NAN));
    if v < min || v > max {
        return bad(format!("it's {} to {}{unit}.", js::num(min), js::num(max)));
    }
    Ok(num_value(if matches!(s.unit, Some("tokens" | "px" | "%" | "milliseconds")) {
        v.round()
    } else {
        (v * 10.0).round() / 10.0
    }))
}

fn text_of(s: &SettingDef, said: &str, low: &str, ctx: &OwnContext, bad: impl Fn(String) -> Res<Value>) -> Res<Value> {
    if s.id == "theme.accent" {
        return if re!(r"(?i)^#[0-9a-f]{6}$").is_match(said) {
            Ok(Value::String(said.to_lowercase()))
        } else {
            bad("give it as #rrggbb.".into())
        };
    }
    if s.id == "start" {
        let Some(m) = re!(r"(?i)^(new|last|project|app)\b\s*:?\s*(.*)$").captures(said) else {
            return bad("say \"new\", \"last\", \"project <name>\" or \"app <id>\".".into());
        };
        let show = m[1].to_lowercase();
        let what = js::trim(&m[2]).to_string();
        if show == "new" || show == "last" {
            return Ok(json!({ "show": show, "project": "", "app": "" }));
        }
        if show == "project" {
            let list = project_list();
            let p = list
                .iter()
                .find(|x| x.id == what)
                .or_else(|| list.iter().find(|x| x.name.to_lowercase() == what.to_lowercase()));
            return match p {
                Some(p) => Ok(json!({ "show": show, "project": p.id, "app": "" })),
                None => bad(format!("there is no project \"{what}\" (projects_list).")),
            };
        }
        return if what.is_empty() {
            bad("say which app (its id).".into())
        } else {
            Ok(json!({ "show": show, "project": "", "app": what }))
        };
    }
    // (A manner: a preset by its id or name, or one of the person's own as the page listed them.)
    if s.id == "talk.manner" {
        let own_raw = browser_of(&ctx.chat_id).and_then(|b| b.get("talk.ownManners").cloned());
        let own_raw = own_raw.filter(js::truthy).map(|v| js::text(&v)).unwrap_or_default();
        let own: Vec<&str> = own_raw.split(';').map(js::trim).filter(|n| !n.is_empty()).collect();
        let hit = MANNERS
            .iter()
            .find(|m| m.id == low || m.name.to_lowercase() == low)
            .map(|m| m.name)
            .filter(|n| !n.is_empty())
            .or_else(|| own.iter().find(|n| n.to_lowercase() == low).copied());
        return match hit {
            Some(h) => Ok(Value::String(h.to_string())),
            None => {
                let names: Vec<&str> = MANNERS.iter().map(|m| m.name).collect();
                let more = if own.is_empty() {
                    String::new()
                } else {
                    format!(", or one of the user's own: {}", own.join(", "))
                };
                bad(format!("it's one of {}{more}.", names.join(", ")))
            }
        };
    }
    if js::len(said) as i64 > s.most.filter(|m| *m != 0).unwrap_or(300) {
        return bad(format!("it's at most {} characters.", most(s)));
    }
    if s.id == "theme.brand" && said.is_empty() {
        return bad("it needs a name.".into());
    }
    Ok(Value::String(said.to_string()))
}
