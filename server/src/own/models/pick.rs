// The model a chat answers with now, and the model a model means (also for settings' model_default).
use super::helpers::text;
use crate::base::*;
use crate::own::reach::reach;
use crate::own::tools::refused;
use crate::refuse;
use crate::shared::types::{ModelInfo, Role};
use crate::store::read_chat;
use std::collections::HashSet;

/// The model a chat answers with now: its running turn's, else its last answer's.
pub fn chat_model(chat_id: &str) -> String {
    if let Some(m) =
        (reach().runs)().into_iter().find(|x| x.chat_id == chat_id).and_then(|r| r.model).filter(|m| !m.is_empty())
    {
        return m;
    }
    read_chat(chat_id)
        .and_then(|c| {
            c.messages
                .into_iter()
                .rev()
                .find(|m| m.role == Role::Assistant && m.model.as_deref().is_some_and(|x| !x.is_empty()))
        })
        .and_then(|m| m.model)
        .unwrap_or_default()
}

fn after_kind(id: &str) -> &str {
    id.find("::").map_or(id, |i| &id[i + 2..])
}

/// The model a model means: its id ("claude-code::haiku"), its name, or words of it ("haiku", "qwen 8b"). Several of
/// one name (one model offered through two providers): the one from the provider of `near`, else the first listed.
pub async fn pick_model(said: Option<&Value>, near: &str, list: Option<Vec<ModelInfo>>) -> Res<ModelInfo> {
    let q = text(said, 300);
    let low = q.to_lowercase();
    if q.is_empty() {
        refuse!("Say which model: its name or id (models_list lists them).");
    }
    let all = match list {
        Some(l) => l,
        None => (reach().models)().await.models,
    };
    if let Some(m) = all.iter().find(|m| m.id.to_lowercase() == low) {
        return Ok(m.clone());
    }
    let words: Vec<&str> = re!(r"[\s,]+").split(&low).filter(|w| !w.is_empty()).collect();
    let named: Vec<&ModelInfo> =
        all.iter().filter(|m| m.name.to_lowercase() == low || after_kind(&m.id).to_lowercase() == low).collect();
    let hits: Vec<&ModelInfo> = if !named.is_empty() {
        named
    } else {
        all.iter()
            .filter(|m| {
                let hay = format!("{} {} {}", m.name, m.id, m.provider).to_lowercase();
                words.iter().all(|w| hay.contains(w))
            })
            .collect()
    };
    if hits.len() == 1 {
        return Ok(hits[0].clone());
    }
    if hits.is_empty() {
        refuse!("No model called \"{}\" answers right now. models_list lists the ones there are.", js::cut(&q, 80));
    }
    // (near.slice(0, near.indexOf("::")): without "::", all but its last character.)
    let near_kind = match near.find("::") {
        Some(i) => &near[..i],
        None => js::slice(near, 0, -1),
    };
    let near_by: Vec<&&ModelInfo> = hits.iter().filter(|m| !near.is_empty() && m.provider_id == near_kind).collect();
    if near_by.len() == 1 {
        return Ok((*near_by[0]).clone());
    }
    if hits.iter().map(|m| m.name.to_lowercase()).collect::<HashSet<_>>().len() == 1 {
        return Ok(hits[0].clone());
    }
    let some: Vec<String> = hits.iter().take(8).map(|m| format!("{} ({}, id {})", m.name, m.provider, m.id)).collect();
    Err(refused(format!(
        "Several models fit \"{}\": {}. Ask the user which, or give its id.",
        js::cut(&q, 80),
        some.join("; ")
    )))
}
