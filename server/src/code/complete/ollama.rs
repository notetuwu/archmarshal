// Asking Ollama: fill in the middle where the model can, else a chat prompt; a model that isn't loaded is only loaded
// when the person allowed it.
use super::request::{Job, chat_messages, failed, look, post};
use super::settings::sized;
use crate::base::*;
use crate::code::workspace::common::bad;
use std::cell::RefCell;
use std::collections::HashSet;

thread_local! {
    /// Which Ollama models can't fill in the middle, or can't have their thinking switched off (found by asking once).
    static NO_INSERT: RefCell<HashSet<String>> = RefCell::default();
    static NO_THINK_SWITCH: RefCell<HashSet<String>> = RefCell::default();
}

pub async fn ollama(j: &Job) -> Res<String> {
    // (A suggestion comes by itself while typing: it never puts another model out.)
    crate::local::room_for(&j.provider, &j.model, true).await?;
    let p = &j.provider;
    let options = json!({
        "num_predict": sized(j.size).tokens,
        "temperature": 0.1,
        "num_ctx": crate::store::read_settings().ai.num_ctx,
    });
    if !j.wake {
        // (Asking Ollama for a model that isn't loaded loads it, which takes a while and the graphics card's memory: a
        // suggestion only does that when the person said it may.)
        let d = look(&format!("{}/api/ps", p.base_url), p, &j.signal).await.unwrap_or(Value::Null);
        let loaded: Vec<String> = d["models"]
            .as_array()
            .map(|m| {
                m.iter()
                    .flat_map(|m| [m["name"].clone(), m["model"].clone()])
                    .map(|v| if js::truthy(&v) { js::text(&v).to_lowercase() } else { String::new() })
                    .collect()
            })
            .unwrap_or_default();
        let want = j.model.to_lowercase();
        if !loaded.contains(&want) && !loaded.contains(&format!("{want}:latest")) {
            return Err(bad(
                409,
                &format!(
                    "Ollama doesn't have {} loaded right now, and a suggestion doesn't load a model. Use it in a chat first, or allow it under Settings → Code editor (\"Start the model when it isn't running\").",
                    j.model
                ),
            ));
        }
    }
    if !NO_INSERT.with_borrow(|n| n.contains(&j.model)) {
        // (An empty suffix would make it an ordinary prompt, answered in sentences: there's always one.)
        let suffix = if j.after.is_empty() { "\n" } else { &j.after };
        let body =
            json!({ "model": j.model, "prompt": j.before, "suffix": suffix, "stream": false, "options": options });
        let res = post(&format!("{}/api/generate", p.base_url), p, &body, &j.signal).await?;
        if res.status().is_success() {
            let d: Value = j.signal.race(res.json()).await??;
            return Ok(text_of(&d["response"]));
        }
        let why = failed(res).await;
        if !re!(r"(?i)does not support (insert|generate)|suffix").is_match(&why) {
            bail!("{why}");
        }
        NO_INSERT.with_borrow_mut(|n| n.insert(j.model.clone()));
    }
    loop {
        let switch = !NO_THINK_SWITCH.with_borrow(|n| n.contains(&j.model));
        let mut body = json!({ "model": j.model, "messages": chat_messages(j), "stream": false });
        if switch {
            body["think"] = json!(false);
        }
        body["options"] = options.clone();
        let res = post(&format!("{}/api/chat", p.base_url), p, &body, &j.signal).await?;
        if res.status().is_success() {
            let d: Value = j.signal.race(res.json()).await??;
            return Ok(text_of(&d["message"]["content"]));
        }
        let why = failed(res).await;
        if switch && re!(r"(?i)think").is_match(&why) {
            NO_THINK_SWITCH.with_borrow_mut(|n| n.insert(j.model.clone()));
            continue;
        }
        bail!("{why}");
    }
}
/// String(x || "")
pub fn text_of(v: &Value) -> String {
    if js::truthy(v) { js::text(v) } else { String::new() }
}
