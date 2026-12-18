// A setting's value now, read where it's kept: settings.json, one of Archmarshal's own routes, or the browser.
use super::browser::browser_of;
use crate::base::*;
use crate::own::OwnContext;
use crate::own::reach::{RouteAnswer, reach};
use crate::own::tools::refused;
use crate::projects::project_list;
use crate::shared::own_settings::*;
use crate::store::read_settings;

/// `o.a.b` along a path ("ai.strataCtx"); None where it isn't.
pub fn at(o: &Value, path: &str) -> Option<Value> {
    path.split('.').try_fold(o, |x, k| x.get(k)).cloned()
}
/// A route's answer, or Refused with `what` and its error.
pub fn ok(r: RouteAnswer, what: &str) -> Res<Value> {
    if r.status >= 300 {
        let why = match r.body.get("error") {
            Some(e) if js::truthy(e) => js::text(e),
            _ => format!("status {}", r.status),
        };
        return Err(refused(format!("{what}: {why}.")));
    }
    Ok(r.body)
}
pub async fn get(path: &str, what: &str) -> Res<Value> {
    ok((reach().route)("GET", path, None).await?, what)
}

pub const SUGGEST: &[(&str, &str)] = &[
    ("editor.suggest", "on"),
    ("editor.suggestModel", "model"),
    ("editor.suggestDelay", "delay"),
    ("editor.suggestSize", "size"),
    ("editor.suggestWake", "wake"),
];
pub fn suggest_key(id: &str) -> &'static str {
    SUGGEST.iter().find(|x| x.0 == id).map_or("", |x| x.1)
}
fn truthy_at(v: &Value, path: &str) -> Value {
    Value::Bool(at(v, path).is_some_and(|x| js::truthy(&x)))
}

/// A setting's value now (None: not known).
pub async fn read_one(s: &SettingDef, ctx: &OwnContext, item: &str) -> Res<Option<Value>> {
    if s.at == SettingWhere::Browser {
        return Ok(browser_of(&ctx.chat_id).and_then(|b| b.get(s.id).cloned()));
    }
    if s.at == SettingWhere::Server {
        let all = read_settings();
        if s.id == "theme.preset" {
            return Ok(Some(Value::String(all.theme.preset.clone())));
        }
        if s.id == "start" {
            let st = &all.start;
            let said = match st.show.as_str() {
                "project" => {
                    let name = project_list().into_iter().find(|p| p.id == st.project).map(|p| p.name);
                    format!("project {}", name.filter(|n| !n.is_empty()).unwrap_or_else(|| st.project.clone()))
                }
                "app" => format!("app {}", st.app),
                other => other.to_string(),
            };
            return Ok(Some(Value::String(said)));
        }
        let v = serde_json::to_value(&*all)?;
        return Ok(at(&v, s.path.unwrap_or("")));
    }
    const VOICE: &str = "Voice input couldn't be read";
    const SPEECH: &str = "Reading aloud couldn't be read";
    const UPDATES: &str = "Updates couldn't be looked at";
    Ok(match s.id {
        "voice.input" => {
            let b = get("/api/voice", VOICE).await?;
            Some(b.get("engine").filter(|e| js::truthy(e)).cloned().unwrap_or(Value::Null))
        }
        "voice.whisper" | "voice.parakeet" | "voice.ultra" => {
            let b = get("/api/voice", VOICE).await?;
            Some(truthy_at(&b, &format!("{}.installed", &s.id[6..])))
        }
        "speech.voices" => Some(truthy_at(&get("/api/voice/speech", SPEECH).await?, "installed")),
        "speech.kokoro" => Some(truthy_at(&get("/api/voice/speech", SPEECH).await?, "kokoro.installed")),
        "speech.voice" | "speech.voiceDe" | "speech.rate" | "speech.auto" => {
            get("/api/voice/speech", SPEECH).await?.get(&s.id[7..]).cloned()
        }
        "editor.suggest"
        | "editor.suggestModel"
        | "editor.suggestDelay"
        | "editor.suggestSize"
        | "editor.suggestWake" => {
            let b = get("/api/code/x/complete", "The editor's suggestions couldn't be read").await?;
            b.get("settings").and_then(|x| x.get(suggest_key(s.id))).cloned()
        }
        "lsp" => {
            let b = get("/api/code/lsp", "The language servers couldn't be read").await?;
            if item.is_empty() {
                Some(b)
            } else {
                let list = b.get("servers").and_then(Value::as_array).cloned().unwrap_or_default();
                list.iter()
                    .find(|x| x.get("id").and_then(Value::as_str) == Some(item))
                    .map(|one| Value::Bool(one.get("ready").is_some_and(js::truthy)))
            }
        }
        "updates" => Some(get("/api/update", UPDATES).await?),
        "updates.auto" => get("/api/update", UPDATES).await?.get("auto").cloned(),
        _ => None,
    })
}
