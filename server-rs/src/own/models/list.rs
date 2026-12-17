// Which models there are and what each is doing (models_list).
use super::helpers::{gb, k_tokens, n};
use super::pick::chat_model;
use super::strata_state::{on_strata, said_chats, strata_now, with_what};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::reach::reach;
use crate::own::tools::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::{ModelInfo, SourceGroup};
use crate::store::{read_chat, read_settings};

pub fn list() -> OwnTool {
    OwnTool {
        name: "models_list",
        label: ["Look at the models", "Looking at the models", "Looked at the models"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "The models there are and what each is doing: the one this chat answers with and how full its context is, the one a new chat starts with, the models on this computer (Strata's: which one is loaded, its context and thinking, when it's stopped if unused; Ollama's: which are loaded and how much of the graphics card they take), the models over the internet, and which chats are working with a local model right now.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(list_run),
    }
}

/// Groups by provider, in the order first met.
fn by_provider<'a>(list: impl Iterator<Item = &'a ModelInfo>) -> Vec<(String, Vec<&'a ModelInfo>)> {
    let mut out: Vec<(String, Vec<&ModelInfo>)> = vec![];
    for m in list {
        match out.iter_mut().find(|x| x.0 == m.provider) {
            Some(x) => x.1.push(m),
            None => out.push((m.provider.clone(), vec![m])),
        }
    }
    out
}
fn names(ms: &[&ModelInfo]) -> String {
    ms.iter().take(30).map(|m| format!("{} (id {})", m.name, m.id)).collect::<Vec<_>>().join(", ")
}

async fn list_run(_a: Args, ctx: OwnContext) -> Res<Answer> {
    let r = reach();
    let (models, now, loaded, served) =
        futures_util::join!((r.models)(), strata_now(), (r.ollama_loaded)(), (r.strata_context)());
    let now = now.ok();
    let ai = read_settings().ai.clone();
    let mine = chat_model(&ctx.chat_id);
    let say = |id: &str| match models.models.iter().find(|m| m.id == id) {
        Some(m) => format!("{} ({}; id {})", m.name, m.provider, m.id),
        None if !id.is_empty() => format!("{id} (not answering right now)"),
        None => "none".into(),
    };
    let mut out: Vec<String> = vec![];
    // This chat, and how full it is.
    let chat = read_chat(&ctx.chat_id);
    let mut usage = chat.as_ref().and_then(|c| c.code.as_ref()).and_then(|c| c.context.clone());
    if usage.is_none()
        && let Some(c) = &chat
        && !mine.is_empty()
        && let Some(f) = crate::ai::find_model(&mine)
    {
        usage = Some(crate::chat::context_use(c, &f.provider, None, None));
    }
    let fill = match usage.filter(|u| u.budget != 0) {
        Some(u) => format!(
            "; its context: about {} of {} tokens ({}%)",
            n(u.used as f64),
            n(u.budget as f64),
            js::num((u.used as f64 / u.budget as f64 * 100.0).round())
        ),
        None => String::new(),
    };
    out.push(format!("This chat answers with: {}{fill}.", say(&mine)));
    out.push(format!(
        "A new chat starts with: {}.",
        if ai.default_model.is_empty() {
            "the first model that can use tools (none set)".to_string()
        } else {
            say(&ai.default_model)
        }
    ));
    // On this computer.
    let local: Vec<&ModelInfo> = models.models.iter().filter(|m| m.local).collect();
    let strata: Vec<&ModelInfo> = local.iter().copied().filter(|m| m.provider_id == "strata").collect();
    let ollama: Vec<&ModelInfo> = local.iter().copied().filter(|m| m.provider_id == "ollama").collect();
    out.push("\nOn this computer:".into());
    let managed = now.as_ref().is_some_and(|x| x.managed);
    if !strata.is_empty() || managed {
        let serving = now.as_ref().map(|x| x.serving.clone()).unwrap_or_default();
        let job = match now.as_ref().and_then(|x| x.job.as_ref()).filter(|j| j.phase == "running") {
            Some(j) => format!(" Starting {} now: {}.", j.model, j.line),
            None => String::new(),
        };
        let stops_at = now.as_ref().map_or(0.0, |x| x.stops_at);
        let stops = if stops_at != 0.0 {
            let at = chrono::DateTime::from_timestamp_millis(stops_at as i64)
                .map(|t| t.with_timezone(&chrono::Local).format("%H:%M").to_string())
                .unwrap_or_default();
            format!(" It's stopped at {at} if nobody asks it anything until then.")
        } else if !serving.is_empty() && ai.strata_idle == 0 {
            " It stays loaded until it's stopped.".into()
        } else {
            String::new()
        };
        let state = if serving.is_empty() {
            "no model loaded.".to_string()
        } else {
            format!(
                "serving {}{}{}.{stops}",
                serving.join(", "),
                if served != 0.0 {
                    format!(", started with a context of {} tokens", k_tokens(served as i64))
                } else {
                    String::new()
                },
                if now.as_ref().is_some_and(|x| x.busy) { ", answering right now" } else { "" }
            )
        };
        let installed = if strata.is_empty() {
            String::new()
        } else {
            let l: Vec<String> = strata
                .iter()
                .map(|m| format!("{}{}", m.name, if m.running == Some(true) { " (running)" } else { "" }))
                .collect();
            format!(" Installed: {}.", l.join(", "))
        };
        out.push(format!(
            "- Strata: {state}{job} Set for the next start: {}.{installed}",
            with_what(ai.strata_ctx, ai.strata_effort.as_str())
        ));
    }
    if loaded.is_some() || !ollama.is_empty() {
        let now_loaded = match &loaded {
            Some(l) if !l.is_empty() => {
                let l: Vec<String> = l
                    .iter()
                    .map(|m| {
                        let on = if m.vram != 0.0 { m.vram } else { m.size };
                        let c = if m.context != 0.0 { format!(", context {}", n(m.context)) } else { String::new() };
                        format!("{} ({} on the graphics card{c})", m.name, gb(on))
                    })
                    .collect();
                format!("; loaded now: {}", l.join(", "))
            }
            Some(_) => "; nothing loaded".into(),
            None => String::new(),
        };
        let inst: Vec<&str> = ollama.iter().map(|m| m.name.as_str()).collect();
        out.push(format!(
            "- Ollama: {}{now_loaded}. Installed: {}. Context asked of its models: {} tokens.",
            if loaded.is_some() { "running" } else { "not running" },
            if inst.is_empty() { "none".to_string() } else { inst.join(", ") },
            n(ai.num_ctx as f64)
        ));
    }
    let others: Vec<String> = local
        .iter()
        .filter(|m| m.provider_id != "strata" && m.provider_id != "ollama")
        .map(|m| format!("{} ({})", m.name, m.provider))
        .collect();
    if !others.is_empty() {
        out.push(format!("- Other local servers: {}.", others.join(", ")));
    }
    if strata.is_empty() && ollama.is_empty() && others.is_empty() && loaded.is_none() && !managed {
        out.push("- none found.".into());
    }
    // On the person's other computers (their names and whether they answer; never their addresses or keys).
    let at = by_provider(models.models.iter().filter(|m| m.place == ModelPlace::Network));
    let silent: Vec<_> = models.sources.iter().filter(|s| s.group == SourceGroup::Network && s.models == 0).collect();
    if !at.is_empty() || !silent.is_empty() {
        out.push("\nOn the user's other computers (used when they answer; never started from here):".into());
        for (p, ms) in &at {
            let stale = models.sources.iter().find(|s| &s.name == p).is_some_and(|s| s.stale == Some(true));
            out.push(format!(
                "- {p}: {}{}",
                names(ms),
                if stale { " (it didn't answer just now: listed from before)" } else { "" }
            ));
        }
        for s in silent {
            let why = if s.note == "not answering" {
                "isn't answering"
            } else if s.note.is_empty() {
                "no models"
            } else {
                &s.note
            };
            out.push(format!("- {}: {why}", s.name));
        }
    }
    // Over the internet, by where.
    let by = by_provider(models.models.iter().filter(|m| m.place == ModelPlace::Online));
    out.push("\nOver the internet:".into());
    for (p, ms) in &by {
        let more = if ms.len() > 30 { format!(" and {} more", ms.len() - 30) } else { String::new() };
        out.push(format!("- {p}: {}{more}", names(ms)));
    }
    if by.is_empty() {
        out.push("- none.".into());
    }
    let missing: Vec<String> = models
        .sources
        .iter()
        .filter(|s| s.models == 0 && !s.note.is_empty())
        .map(|s| format!("{} ({})", s.name, s.note))
        .collect();
    if !missing.is_empty() {
        out.push(format!("Not available: {}.", missing.join(", ")));
    }
    let busy = on_strata();
    if !busy.is_empty() {
        out.push(format!("\nWorking with Strata's model right now: {}.", said_chats(&busy, &ctx.chat_id)));
    }
    done(out.join("\n"))
}
