// What an added app asks of the models: the list it may pick from, a model got ready for it, and one answer asked here
// for it (so an app needs no keys and no model servers).
use super::loaded::{loaded_local, same};
use super::room::ready_for_app;
use crate::ai::{Ask, ToolDef, ask_model, find_model, is_local_url, list_models, providers};
use crate::base::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::*;
use std::cell::RefCell;

/// The provider a server's address belongs to: apps that talk to a server themselves know it by that.
pub fn provider_at(base: &str) -> Option<Provider> {
    let bare = |u: &str| {
        let u = u.trim_end_matches('/');
        u.strip_suffix("/v1").unwrap_or(u).replacen("//localhost", "//127.0.0.1", 1)
    };
    providers().into_iter().find(|p| !p.base_url.is_empty() && bare(&p.base_url) == bare(base))
}

/// GET /api/share/models: every model the chat's own menu has, with the server it answers at (for a local one), and
/// the one an app should use unless the person picks another: the loaded one, else the one new chats start with.
pub async fn models_for_app() -> Value {
    let (list, loaded) = futures_util::join!(list_models(), loaded_local());
    let known = providers();
    let is_loaded = |m: &ModelInfo| {
        loaded.iter().any(|l| {
            m.id.strip_prefix(&l.provider_id)
                .and_then(|r| r.strip_prefix("::"))
                .is_some_and(|rest| same(&l.model, rest))
        })
    };
    let models: Vec<Value> = list
        .models
        .iter()
        .map(|m| {
            let mut v = json!({
                "id": m.id, "name": m.name, "provider": m.provider, "providerId": m.provider_id, "place": m.place,
                "local": m.local, "loaded": is_loaded(m),
            });
            let o = v.as_object_mut().expect("an object");
            for (k, x) in [("tools", m.tools), ("vision", m.vision)] {
                if let Some(x) = x {
                    o.insert(k.into(), json!(x));
                }
            }
            if let Some(t) = m.thinking {
                o.insert("thinking".into(), json!(t));
            }
            let p = known.iter().find(|p| p.id == m.provider_id);
            if let Some(p) =
                p.filter(|p| p.place != ModelPlace::Online && p.api_key.as_deref().is_none_or(str::is_empty))
            {
                o.insert("kind".into(), json!(p.kind));
                o.insert("url".into(), json!(p.base_url.strip_suffix("/v1").unwrap_or(&p.base_url)));
            }
            v
        })
        .collect();
    let s = crate::store::read_settings();
    let current = models
        .iter()
        .find(|m| m["loaded"] == Value::Bool(true))
        .or_else(|| models.iter().find(|m| m["id"].as_str() == Some(&s.ai.default_model)))
        .map_or_else(String::new, |m| js::text(&m["id"]));
    json!({ "thinking": crate::app_share::app_level(s.ai.strata_effort), "models": models, "current": current })
}

/// POST /api/share/ready: an app is about to ask a model itself ({ model } as the list names it, or { url, name }).
pub async fn ready_request(b: &Value, signal: &Signal) -> Res {
    let found = b.get("model").and_then(Value::as_str).and_then(find_model);
    let url = b.get("url").and_then(Value::as_str);
    let (provider, model) = match found {
        Some(f) => (Some(f.provider), f.model),
        None => (url.and_then(provider_at), b.get("name").filter(|n| js::truthy(n)).map(js::text).unwrap_or_default()),
    };
    // (A server on this computer that isn't in the settings isn't the app's to use.)
    let Some(provider) = provider.filter(|_| !model.is_empty()) else {
        if url.is_some_and(|u| !is_local_url(u)) {
            return Ok(());
        }
        bail!("That model isn't one of those set up here.");
    };
    let auto = b.get("auto") == Some(&Value::Bool(true));
    ready_for_app(&provider, &model, Some(signal), auto).await
}

/// POST /api/share/chat: one answer of any model of the list, asked here, so an app needs no keys and no model
/// servers. The answer with "thinking".
pub async fn chat_for_app(b: &Value, signal: &Signal) -> Res<Value> {
    let id = b.get("model").filter(|m| js::truthy(m)).map(js::text).unwrap_or_default();
    let Some(found) = find_model(&id) else { bail!("That model isn't set up here (any more). Pick another.") };
    let messages: Vec<ModelMessage> = b
        .get("messages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|m| {
            matches!(m.get("role").and_then(Value::as_str), Some("system" | "user" | "assistant" | "tool"))
                && m.get("content").is_some_and(Value::is_string)
        })
        .map(|m| {
            serde_json::from_value(m.clone()).unwrap_or_else(|_| ModelMessage {
                role: serde_json::from_value(m["role"].clone()).unwrap_or_default(),
                content: js::text(&m["content"]),
                ..Default::default()
            })
        })
        .collect();
    let tools: Vec<ToolDef> = b
        .get("tools")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|t| {
            let name = t.get("name")?.as_str()?;
            Some(ToolDef {
                name: name.into(),
                description: t.get("description").filter(|d| js::truthy(d)).map(js::text).unwrap_or_default(),
                parameters: t
                    .get("parameters")
                    .filter(|p| js::truthy(p))
                    .cloned()
                    .unwrap_or_else(|| json!({ "type": "object", "properties": {} })),
            })
        })
        .collect();
    let auto = b.get("auto") == Some(&Value::Bool(true));
    ready_for_app(&found.provider, &found.model, Some(signal), auto).await?;
    let thinking = Rc::new(RefCell::new(String::new()));
    let t = thinking.clone();
    let mut a = Ask::plain(found.provider, &found.model, messages, signal.clone());
    a.tools = Rc::new(tools);
    a.on_thinking = Rc::new(move |d| t.borrow_mut().push_str(d));
    let answer = ask_model(a).await?;
    let calls: Vec<Value> =
        answer.tool_calls.into_iter().map(|c| json!({ "id": c.id, "name": c.name, "args": c.args })).collect();
    Ok(json!({ "text": answer.text, "toolCalls": calls, "thinking": thinking.take() }))
}
