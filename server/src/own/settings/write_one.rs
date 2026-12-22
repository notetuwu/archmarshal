// A setting written where it's kept; the page of the chat is told.
use super::browser::{browser_of, set};
use super::read_one::{ok, suggest_key};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::reach::reach;
use crate::refuse;
use crate::shared::own_settings::*;
use crate::shared::theme::preset;
use crate::shared::types::ChatEvent;
use crate::store::{read_settings, write_settings};

/// Black or white, whichever reads better on `hex`.
fn ink_on(hex: &str) -> &'static str {
    let c = |i: usize| {
        let c = hex.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).map_or(f64::NAN, f64::from) / 255.0;
        if c <= 0.03928 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
    };
    if 0.2126 * c(1) + 0.7152 * c(3) + 0.0722 * c(5) > 0.18 { "#111111" } else { "#ffffff" }
}

fn event(s: &SettingDef, v: &Value, server: Option<bool>) -> ChatEvent {
    ChatEvent::Setting { id: s.id.into(), value: v.clone(), server }
}

/// Writes it where it's kept; the page of the chat is told (it reads its settings again, or sets the browser's).
pub async fn write_one(s: &SettingDef, v: &Value, ctx: &OwnContext, item: &str) -> Res {
    if s.at == SettingWhere::Browser {
        if !(reach().tell_page)(&ctx.chat_id, event(s, v, None)) {
            refuse!(
                "No page of this chat is open to set it in (it's kept in the browser). The user can change it in Settings → {}.",
                s.place
            );
        }
        let mut now = browser_of(&ctx.chat_id).unwrap_or_default();
        now.insert(s.id.into(), v.clone());
        set(&ctx.chat_id, now);
        return Ok(());
    }
    if s.at == SettingWhere::Server {
        write_server(s, v)?;
    } else {
        write_route(s, v, item).await?;
    }
    (reach().tell_page)(&ctx.chat_id, event(s, v, Some(true)));
    Ok(())
}

fn write_server(s: &SettingDef, v: &Value) -> Res {
    let now = read_settings();
    let path = s.path.unwrap_or("");
    if s.id == "start" {
        write_settings(&json!({ "start": v }))?;
    } else if path.starts_with("theme") {
        let mut t = serde_json::to_value(&now.theme)?;
        if s.id == "theme.preset" {
            let id = js::text(v);
            // (A preset is only the look: the name, the tagline, the picture behind and the layout stay the person's.)
            if let Some(p) = preset(&id) {
                let mut look = serde_json::to_value(p.theme())?;
                for keep in ["brand", "tagline", "wallpaper", "layout"] {
                    look[keep] = t[keep].take();
                }
                t = look;
            }
            t["preset"] = Value::String(id);
        } else if s.id == "theme.accent" {
            let hex = js::text(v);
            t["colors"]["accentInk"] = Value::String(ink_on(&hex).into());
            t["colors"]["accent"] = Value::String(hex);
            t["preset"] = Value::String(String::new());
        } else {
            let keys: Vec<&str> = path.split('.').skip(1).collect();
            if let Some((last, rest)) = keys.split_last() {
                let mut o = &mut t;
                for k in rest {
                    o = &mut o[*k];
                }
                o[*last] = v.clone();
            }
            // (As the Theme page does: a look changed by hand is no preset any more; the name and the picture aren't
            // the look.)
            if !re!(r"^theme\.(brand|tagline|wallpaper|layout)").is_match(path) {
                t["preset"] = Value::String(String::new());
            }
        }
        write_settings(&json!({ "theme": t }))?;
    } else if path == "ai.autoStart.ollama" || path == "ai.autoStart.strata" || path == "ai.autoStart.basalt" {
        let mut a = serde_json::to_value(&now.ai.auto_start)?;
        let which = path.split('.').nth(2).unwrap_or("");
        a[which] = v.clone();
        // (Strata or Basalt, not both: the one asked for now takes the other's place.)
        if v == &json!(true) && which != "ollama" {
            a[if which == "strata" { "basalt" } else { "strata" }] = json!(false);
        }
        write_settings(&json!({ "ai": { "autoStart": a } }))?;
    } else {
        let mut ai = Map::new();
        ai.insert(path.split('.').nth(1).unwrap_or("").into(), v.clone());
        write_settings(&json!({ "ai": ai }))?;
    }
    Ok(())
}

async fn write_route(s: &SettingDef, v: &Value, item: &str) -> Res {
    let route = reach().route.clone();
    let on = js::truthy(v);
    let (got, what) = match s.id {
        "voice.input" => (
            route("PUT", "/api/voice/engine", Some(json!({ "engine": v }))).await?,
            "Voice input's model wasn't changed",
        ),
        "voice.whisper" | "voice.parakeet" | "voice.ultra" => {
            let p = format!("/api/voice/{}", &s.id[6..]);
            (route(if on { "POST" } else { "DELETE" }, &p, None).await?, gone(on))
        }
        "speech.voices" | "speech.kokoro" => {
            let p = format!("/api/voice/{}", if s.id == "speech.kokoro" { "kokoro" } else { "supertonic" });
            (route(if on { "POST" } else { "DELETE" }, &p, None).await?, gone(on))
        }
        "speech.voice" | "speech.voiceDe" | "speech.rate" | "speech.auto" => {
            let mut b = Map::new();
            b.insert(s.id[7..].into(), v.clone());
            (route("PUT", "/api/voice/speech", Some(Value::Object(b))).await?, "Reading aloud wasn't changed")
        }
        "editor.suggest"
        | "editor.suggestModel"
        | "editor.suggestDelay"
        | "editor.suggestSize"
        | "editor.suggestWake" => {
            let mut b = Map::new();
            b.insert(suggest_key(s.id).into(), v.clone());
            (
                route("PUT", "/api/code/x/complete", Some(Value::Object(b))).await?,
                "The editor's suggestions weren't changed",
            )
        }
        "lsp" => {
            let r = if on {
                route("POST", &format!("/api/code/lsp/{item}/install"), Some(json!({}))).await?
            } else {
                route("DELETE", &format!("/api/code/lsp/{item}"), None).await?
            };
            (r, if on { "It wasn't installed" } else { "It wasn't removed" })
        }
        "updates.auto" => (route("PUT", "/api/update/auto", Some(json!({ "auto": v }))).await?, "It wasn't changed"),
        _ => refuse!("{} can't be changed from a chat.", s.title),
    };
    ok(got, what)?;
    Ok(())
}
fn gone(on: bool) -> &'static str {
    if on { "The download didn't start" } else { "It wasn't removed" }
}
