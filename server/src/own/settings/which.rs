// Which setting a model means, the guard for what's never a chat's, and a line of settings_read.
use super::browser::text;
use super::read_one::read_one;
use super::value::{allowed, say};
use crate::base::*;
use crate::own::OwnContext;
use crate::refuse;
use crate::shared::own_settings::*;

/// One of NEVER that `said` names (by its id, its title, or words a request for it has).
pub fn never_of(said: &str) -> Option<&'static NeverDef> {
    let low = said.to_lowercase();
    let low = js::trim(&low);
    if low.is_empty() {
        return None;
    }
    never()
        .iter()
        .find(|n| n.id == low || n.title.to_lowercase() == low)
        .or_else(|| never().iter().find(|n| n.words.iter().any(|w| has_word(low, w))))
}
/// `(^|[^a-z])w($|[^a-z])` found in `s`.
fn has_word(s: &str, w: &str) -> bool {
    let not_az = |c: Option<char>| c.is_none_or(|c| !c.is_ascii_lowercase());
    overlapping(s, w).any(|i| not_az(s[..i].chars().next_back()) && not_az(s[i + w.len()..].chars().next()))
}
/// Every place `w` starts in `s`, overlapping ones too.
fn overlapping<'a>(s: &'a str, w: &'a str) -> impl Iterator<Item = usize> + 'a {
    s.char_indices().map(|(i, _)| i).filter(move |&i| s[i..].starts_with(w))
}

/// The setting `said` means: its id, its title, or words of its title. Refused (with where in Settings) for what
/// NEVER holds, before anything else is looked at.
pub fn setting_of(said: Option<&Value>) -> Res<&'static SettingDef> {
    let q = text(said, 200);
    let low = q.to_lowercase();
    if q.is_empty() {
        refuse!("Say which setting: its id (settings_read lists them).");
    }
    if let Some(s) = settings().iter().find(|s| s.id.to_lowercase() == low) {
        return Ok(s);
    }
    let titled: Vec<_> = settings().iter().filter(|s| s.title.to_lowercase() == low).collect();
    if titled.len() == 1 {
        return Ok(titled[0]);
    }
    if let Some(n) = never_of(&q) {
        refuse!("{}", never_answer(n));
    }
    let words: Vec<&str> = low.split_whitespace().collect();
    let hits: Vec<&SettingDef> = settings()
        .iter()
        .filter(|s| {
            let all = format!("{} {} {}", s.id, s.title, s.place).to_lowercase();
            words.iter().all(|w| all.contains(w))
        })
        .collect();
    if hits.len() == 1 {
        return Ok(hits[0]);
    }
    let q80 = js::cut(&q, 80);
    if hits.is_empty() {
        refuse!("There is no setting \"{q80}\" a chat can change. settings_read lists them.");
    }
    let l: Vec<String> = hits.iter().take(8).map(|s| format!("{} (\"{}\")", s.id, s.title)).collect();
    refuse!("Several settings fit \"{q80}\": {}. Give its id.", l.join(", "))
}

fn get<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).unwrap_or(&Value::Null)
}

/// One line of settings_read for a setting and its value now.
pub async fn line(s: &SettingDef, ctx: &OwnContext, full: bool) -> String {
    let head = format!("- {}: \"{}\" (Settings → {})", s.id, s.title, s.place);
    match line_of(s, ctx, full, &head).await {
        Ok(l) => l,
        Err(e) => format!("{head}: couldn't be read ({})", e.message),
    }
}
async fn line_of(s: &SettingDef, ctx: &OwnContext, full: bool, head: &str) -> Res<String> {
    if s.id == "updates" {
        if !full {
            return Ok(format!(
                "{head}: ask for it by name (settings_read with find \"updates\") to look for a newer version."
            ));
        }
        let u = read_one(s, ctx, "").await?.unwrap_or(Value::Null);
        let info = get(&u, "info");
        let info_said = if js::truthy(info) {
            if js::truthy(get(info, "newer")) {
                format!("; {} is out (the user installs it in Settings → Updates)", js::text(get(info, "latest")))
            } else {
                "; it's the newest".into()
            }
        } else {
            String::new()
        };
        let err = get(&u, "error");
        return Ok(format!(
            "{head}: version {} runs{info_said}{}{}.",
            js::text(get(&u, "version")),
            if js::truthy(err) { format!("; looking failed: {}", js::text(err)) } else { String::new() },
            if js::truthy(get(&u, "packaged")) {
                ""
            } else {
                " (a copy run from its folder: it doesn't update itself)"
            }
        ));
    }
    if s.id == "lsp" {
        let b = read_one(s, ctx, "").await?.unwrap_or(Value::Null);
        let list = get(&b, "servers").as_array().cloned().unwrap_or_default();
        let lines: Vec<String> = list.iter().map(lsp_line).collect();
        return Ok(format!("{head}:\n{}", lines.join("\n")));
    }
    let v = read_one(s, ctx, "").await?;
    let value = match &v {
        None if s.at == SettingWhere::Browser => "not known (the page didn't say)".to_string(),
        None => "not known".into(),
        Some(v) => say(s, v),
    };
    let may = if s.read_only == Some(true) { String::new() } else { format!(" [{}]", allowed(s)) };
    Ok(format!("{head}: {value}{may}{}", if full { format!(". {}", s.about) } else { String::new() }))
}
fn lsp_line(x: &Value) -> String {
    let exts: Vec<String> = get(x, "exts").as_array().map(|a| a.iter().map(js::text).collect()).unwrap_or_default();
    let err = get(x, "error");
    let state = if js::truthy(get(x, "installing")) {
        "being installed".to_string()
    } else if js::truthy(get(x, "ready")) {
        "ready".into()
    } else if get(x, "source").as_str() == Some("download") {
        "not installed (a download)".into()
    } else if js::truthy(err) {
        format!("not found: {}", js::text(err))
    } else {
        "not found (a program of the user's own, on the PATH)".into()
    };
    format!("  - {}: {} (.{}): {state}", js::text(get(x, "id")), js::text(get(x, "name")), exts.join(", ."))
}

/// What's wrong with the table (said once; with any, no setting tool is offered).
pub fn problems() -> Vec<String> {
    table_problems(settings())
}
