// Settings → Local models → Other computers: model servers on the person's other computers (a Raspberry Pi with
// Ollama, a desktop with llama.cpp's server or LM Studio). They're kept in ai.servers like any server added by hand,
// with what they speak (`kind`); this finds out what answers at an address typed loosely ("raspberrypi.local",
// "192.168.1.50:11434"), how fast, and which models it has (an Ollama's sizes and which are loaded, when it says).
// Nothing here starts, installs or downloads anything on that computer. Keys stay on this server: the page sends one
// it typed, or the id of a saved server whose key is used; none is ever sent back.
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::shared::network::{ModelPlace, ServerKind, base_for, key_in_the_open, loose_address, place_of_url};
use serde::Serialize;
use std::time::Duration;

/// How long a computer on the network may take to answer a test: a Raspberry Pi can be slow.
pub const TEST_MS: u64 = 8000;

#[derive(Clone, Debug, Default, Serialize)]
pub struct MachineModel {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "crate::shared::num::opt")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loaded: Option<bool>,
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<ServerKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub place: Option<ModelPlace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ms: Option<i64>,
    pub models: Vec<MachineModel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_in_the_open: Option<bool>,
}

/// JSON within `ms`; an error saying the status when it isn't 2xx.
async fn get_json(url: &str, key: Option<&str>, ms: u64) -> Res<Value> {
    let work = async {
        let mut r = client::http().get(url);
        if let Some(k) = key.filter(|k| !k.is_empty()) {
            r = r.bearer_auth(k);
        }
        let res = r.send().await.map_err(crate::ai::fetch_err)?;
        if !res.status().is_success() {
            bail!("{}", res.status().as_u16());
        }
        let b = res.bytes().await.map_err(crate::ai::fetch_err)?;
        Ok(serde_json::from_slice(&b)?)
    };
    tokio::time::timeout(Duration::from_millis(ms), work)
        .await
        .unwrap_or_else(|_| Err(Fail::kind("TimeoutError", "The operation was aborted due to timeout")))
}

fn ollama_models(tags: &Value, ps: Option<&Value>) -> Vec<MachineModel> {
    let list = |v: Option<&Value>| v.and_then(|v| v.get("models")).and_then(Value::as_array).cloned().unwrap_or_default();
    let loaded: Vec<String> = list(ps)
        .iter()
        .map(|m| m.get("name").filter(|n| js::truthy(n)).or_else(|| m.get("model").filter(|n| js::truthy(n))).map(js::text).unwrap_or_default())
        .collect();
    list(Some(tags))
        .iter()
        .filter_map(|m| {
            let name = m.get("name").filter(|n| js::truthy(n)).map(js::text)?;
            if re!(r"(?i)embed").is_match(&name) {
                return None;
            }
            let size = m.get("size").filter(|s| js::truthy(s)).map(js::number);
            let params = m.pointer("/details/parameter_size").filter(|p| js::truthy(p)).map(js::text);
            Some(MachineModel { loaded: Some(loaded.contains(&name)), name, size, params })
        })
        .collect()
}
fn open_ai_models(d: &Value) -> Vec<MachineModel> {
    let list = d.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
    list.iter()
        .map(|m| MachineModel { name: m.get("id").filter(|i| js::truthy(i)).map(js::text).unwrap_or_default(), ..Default::default() })
        .filter(|m| !m.name.is_empty())
        .collect()
}

/// What answers at an address: Ollama (its /api/tags) or the OpenAI API (/v1/models), how fast, and its models.
/// `kind` given: only that is tried.
pub async fn test_machine(typed: &str, kind: Option<ServerKind>, key: Option<&str>, ms: u64) -> TestResult {
    let Some(at) = loose_address(typed) else {
        return TestResult { error: Some("That isn't an address.".into()), ..Default::default() };
    };
    let (ollama_base, open_base) = (base_for(ServerKind::Ollama, &at), base_for(ServerKind::Openai, &at));
    let started = js::now();
    let has_key = key.is_some_and(|k| !k.is_empty());
    let skipped = || Err(Fail::new("skipped"));
    let try_ollama = async {
        if kind == Some(ServerKind::Openai) { skipped() } else { get_json(&format!("{ollama_base}/api/tags"), key, ms).await }
            .map(|d| (d, js::now() - started))
    };
    let try_open = async {
        if kind == Some(ServerKind::Ollama) { skipped() } else { get_json(&format!("{open_base}/models"), key, ms).await }
            .map(|d| (d, js::now() - started))
    };
    let (o, a) = futures_util::join!(try_ollama, try_open);
    // (Ollama answers the OpenAI API too: when its own does, it's Ollama.)
    if let Ok((d, took)) = &o
        && d.get("models").is_some_and(Value::is_array)
    {
        let ps = get_json(&format!("{ollama_base}/api/ps"), key, ms).await.ok();
        return TestResult {
            ok: true,
            kind: Some(ServerKind::Ollama),
            place: Some(place_of_url(&ollama_base)),
            ms: Some(*took),
            models: ollama_models(d, ps.as_ref()),
            key_in_the_open: Some(key_in_the_open(&ollama_base, has_key)),
            base_url: Some(ollama_base),
            error: None,
        };
    }
    if let Ok((d, took)) = &a
        && d.get("data").is_some_and(Value::is_array)
    {
        return TestResult {
            ok: true,
            kind: Some(ServerKind::Openai),
            place: Some(place_of_url(&open_base)),
            ms: Some(*took),
            models: open_ai_models(d),
            key_in_the_open: Some(key_in_the_open(&open_base, has_key)),
            base_url: Some(open_base),
            error: None,
        };
    }
    let why: Vec<String> = [o.err(), a.err()].into_iter().flatten().map(|e| e.message).filter(|m| !m.is_empty() && m != "skipped").collect();
    let error = if why.iter().any(|m| re!(r"^40[13]").is_match(m)) {
        "the key was refused"
    } else if why.iter().any(|m| re!(r"^\d{3}$").is_match(m)) {
        "something answered, but not a model server"
    } else {
        "not answering"
    };
    TestResult { error: Some(error.into()), key_in_the_open: Some(key_in_the_open(&open_base, has_key)), ..Default::default() }
}

/// /api/machines/test: what answers at an address (POST { address, kind, apiKey?, id? }). /api/machines/<id>: a saved
/// one's models now.
pub async fn handle_machines(req: &Rc<Req>) -> Handled {
    let (method, p) = (req.method(), req.path());
    let Some(id) = p.strip_prefix("/api/machines/") else { return Ok(None) };
    let body = if method == "GET" { Value::Null } else { req.json().await? };
    let servers = crate::store::read_settings().ai.servers.clone();
    if method == "POST" && p == "/api/machines/test" {
        let kind = match body.get("kind").and_then(Value::as_str) {
            Some("ollama") => Some(ServerKind::Ollama),
            Some("openai") => Some(ServerKind::Openai),
            _ => None,
        };
        let typed = body.get("apiKey").and_then(Value::as_str).map(js::trim).filter(|k| !k.is_empty()).map(|k| js::cut(k, 400).to_string());
        let saved = servers.iter().find(|s| body.get("id").is_some_and(|i| i.as_str() == Some(&s.id)));
        let key = typed.or_else(|| saved.and_then(|s| s.api_key.clone()));
        let address = body.get("address").filter(|a| js::truthy(a)).map(js::text).unwrap_or_default();
        return reply::reply(200, &test_machine(js::cut(&address, 300), kind, key.as_deref(), TEST_MS).await);
    }
    if method == "GET"
        && let Some(s) = servers.iter().find(|x| x.id == id)
    {
        let kind = Some(s.kind.unwrap_or(ServerKind::Openai));
        return reply::reply(200, &test_machine(&s.base_url, kind, s.api_key.as_deref(), TEST_MS).await);
    }
    reply::reply(404, &json!({ "error": "Not found" }))
}
