// One source's own list of models: each kind of server and service is asked its own way, and what can't hold a
// conversation is left out.
use super::http::{auth, get_json};
use crate::base::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::{CloudId, ModelInfo, Provider, ProviderKind, Thinking};

/// How long a model list may take from another computer (a Raspberry Pi may be slow).
pub const NETWORK_LIST_MS: u64 = 8000;
/// How long a model list may take: a server on this computer answers at once or isn't running; another computer may be
/// slow; a service on the internet, in between.
fn wait(p: &Provider, here: u64) -> u64 {
    match p.place {
        ModelPlace::Here => here,
        ModelPlace::Network => NETWORK_LIST_MS,
        ModelPlace::Online => 10000,
    }
}
fn list(d: &Value, key: &str) -> Vec<Value> {
    d.get(key).and_then(Value::as_array).cloned().unwrap_or_default()
}
fn id_of(m: &Value) -> String {
    js::text(m.get("id").unwrap_or(&Value::Null))
}

pub async fn models_of(p: &Provider) -> Res<Vec<ModelInfo>> {
    let code = crate::code::harness::can_code(p).then_some(true);
    let info = |model: &str, name: &str| ModelInfo {
        id: format!("{}::{model}", p.id),
        name: name.into(),
        provider: p.name.clone(),
        provider_id: p.id.clone(),
        local: p.local,
        place: p.place,
        code,
        ..ModelInfo::default()
    };
    if p.kind == ProviderKind::Claude {
        let all = crate::claude::claude_models().await;
        return Ok(all
            .iter()
            .map(|(id, name)| ModelInfo { tools: Some(true), vision: Some(true), ..info(id, name) })
            .collect());
    }
    if p.kind == ProviderKind::Ollama {
        let d = get_json(&format!("{}/api/tags", p.base_url), &auth(p), wait(p, 1500)).await?;
        let mut out = vec![];
        for m in list(&d, "models") {
            let name = js::text(m.get("name").unwrap_or(&Value::Null));
            if re!(r"(?i)embed").is_match(&name) {
                continue;
            }
            let mut it = info(&name, &name);
            if let Some(caps) = m.get("capabilities").and_then(Value::as_array) {
                let has = |c: &str| caps.iter().any(|x| x.as_str() == Some(c));
                it.tools = Some(has("tools"));
                it.vision = Some(has("vision"));
                it.thinking = has("thinking").then_some(Thinking::Onoff);
            }
            out.push(it);
        }
        return Ok(out);
    }
    if p.id == "strata" {
        // What it serves now, and every other model it has installed: picking one of those starts Strata with it.
        let served: Option<Vec<String>> = get_json(&format!("{}/models", p.base_url), &auth(p), 1200)
            .await
            .ok()
            .map(|d| list(&d, "data").iter().map(id_of).filter(|s| !s.is_empty()).collect());
        let rest: Vec<String> = crate::strata::strata_installed()
            .await
            .into_iter()
            .filter(|id| !served.iter().flatten().any(|s| s.to_lowercase() == id.to_lowercase()))
            .collect();
        if served.is_none() && rest.is_empty() {
            bail!("fetch failed");
        }
        let levels = |running: bool, id: &str| ModelInfo {
            thinking: Some(Thinking::Levels),
            running: running.then_some(true),
            starts: (!running).then_some(true),
            ..info(id, id)
        };
        let mut out: Vec<ModelInfo> = served.iter().flatten().map(|id| levels(true, id)).collect();
        out.extend(rest.iter().map(|id| levels(false, id)));
        return Ok(out);
    }
    if p.id == "basalt" {
        // What it serves (only a Basalt: the port is a usual one of other servers), and the other packs that are here.
        let base = p.base_url.strip_suffix("/v1").unwrap_or(&p.base_url);
        let health = get_json(&format!("{base}/health"), &auth(p), 1200).await.ok();
        let served = health.as_ref().and_then(crate::basalt::health_of_value).map(|h| h.model);
        let packs = crate::basalt::pack_names();
        if served.is_none() && packs.is_empty() {
            bail!("fetch failed");
        }
        let vision = crate::store::read_settings().ai.basalt_vision;
        let one = |id: &str, running: bool| ModelInfo {
            vision: Some(vision),
            thinking: Some(Thinking::Levels),
            running: running.then_some(true),
            starts: (!running).then_some(true),
            ..info(id, id)
        };
        let mut out = vec![];
        let mut rest = packs;
        if let Some(model) = served {
            // (Under the pack's own name when it's one of them, so a chat keeps its model however it was started.)
            let at = rest.iter().position(|n| crate::basalt::same_pack(n, &model));
            let name = at.map_or(model, |i| rest.remove(i));
            out.push(one(&name, true));
        }
        out.extend(rest.iter().map(|id| one(id, false)));
        return Ok(out);
    }
    if p.cloud == Some(CloudId::Anthropic) {
        // (Its model list wants Anthropic's own headers; chatting goes through its OpenAI-compatible endpoint.)
        let key = p.api_key.clone().unwrap_or_default();
        let headers = [("x-api-key", key), ("anthropic-version", "2023-06-01".into())];
        let d = get_json(&format!("{}/models?limit=100", p.base_url), &headers, 10000).await?;
        return Ok(list(&d, "data")
            .iter()
            .filter(|m| id_of(m).starts_with("claude-"))
            .map(|m| {
                let id = id_of(m);
                let name = m.get("display_name").filter(|n| js::truthy(n)).map_or_else(|| id.clone(), js::text);
                ModelInfo { tools: Some(true), vision: Some(true), ..info(&id, &name) }
            })
            .collect());
    }
    let d = get_json(&format!("{}/models", p.base_url), &auth(p), wait(p, 1200)).await?;
    // (A Basalt on this port is listed as Basalt, not as the server whose usual port it is.)
    if p.id == "vllm" && list(&d, "data").iter().any(|m| m.get("owned_by") == Some(&json!("basalt"))) {
        bail!("fetch failed");
    }
    let not_chat =
        re!(r"(?i)embed|whisper|tts|dall-e|moderation|audio|realtime|transcribe|image|imagen|veo|aqa|rerank|guard");
    let mut all: Vec<Value> = list(&d, "data")
        .into_iter()
        .filter(|m| m.get("id").is_some_and(js::truthy) && !not_chat.is_match(&id_of(m)))
        .collect();
    let created = |m: &Value| m.get("created").map_or(0.0, js::number);
    let newest_first = |all: &mut Vec<Value>| {
        all.sort_by(|a, b| {
            let (a, b) = (created(a), created(b));
            let (a, b) = (if a.is_nan() { 0.0 } else { a }, if b.is_nan() { 0.0 } else { b });
            b.partial_cmp(&a).unwrap_or(std::cmp::Ordering::Equal)
        })
    };
    match p.cloud {
        Some(CloudId::Openai) => {
            let skip = re!(r"search|codex|instruct|babbage|davinci|-\d{4}-\d{2}-\d{2}$");
            all.retain(|m| re!(r"^(gpt-|o\d)").is_match(&id_of(m)) && !skip.is_match(&id_of(m)));
            newest_first(&mut all);
            all.truncate(25);
        }
        Some(CloudId::Openrouter) => {
            let labs = re!(r"^(anthropic|openai|google|qwen|deepseek|mistralai|meta-llama|x-ai|moonshotai|z-ai)/");
            all.retain(|m| {
                let tools = m.get("supported_parameters").and_then(Value::as_array);
                labs.is_match(&id_of(m)) && tools.is_some_and(|t| t.iter().any(|x| x.as_str() == Some("tools")))
            });
            newest_first(&mut all);
            all.truncate(40);
        }
        Some(CloudId::Gemini) => {
            let bare = |m: &Value| id_of(m).trim_start_matches("models/").to_string();
            let shown = super::gemini::worth_showing(&all.iter().map(bare).collect::<Vec<_>>());
            all.retain(|m| shown.contains(&bare(m)));
        }
        _ => {}
    }
    Ok(all
        .iter()
        .map(|m| {
            let id = id_of(m);
            let bare = id.strip_prefix("models/").unwrap_or(&id);
            let name = match (p.cloud, m.get("name").filter(|n| js::truthy(n))) {
                (Some(CloudId::Openrouter), Some(n)) => js::text(n),
                (Some(CloudId::Openrouter), None) => id.clone(),
                _ => bare.to_string(),
            };
            info(bare, &name)
        })
        .collect())
}

/// The names of the models a service's key can use (its own list).
pub async fn key_models(id: CloudId) -> Res<Vec<String>> {
    let Some(p) = super::providers().into_iter().find(|x| x.cloud == Some(id)) else { return Ok(vec![]) };
    Ok(models_of(&p).await?.into_iter().map(|m| m.id[m.id.find("::").map_or(0, |i| i + 2)..].to_string()).collect())
}
