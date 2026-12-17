// Asking a model server on another computer: JSON within a time, and its list of models in plain shape.
use super::MachineModel;
use crate::base::*;
use std::time::Duration;

/// JSON within `ms`; an error saying the status when it isn't 2xx.
pub async fn get_json(url: &str, key: Option<&str>, ms: u64) -> Res<Value> {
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

pub fn ollama_models(tags: &Value, ps: Option<&Value>) -> Vec<MachineModel> {
    let list =
        |v: Option<&Value>| v.and_then(|v| v.get("models")).and_then(Value::as_array).cloned().unwrap_or_default();
    let loaded: Vec<String> = list(ps)
        .iter()
        .map(|m| {
            m.get("name")
                .filter(|n| js::truthy(n))
                .or_else(|| m.get("model").filter(|n| js::truthy(n)))
                .map(js::text)
                .unwrap_or_default()
        })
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
pub fn open_ai_models(d: &Value) -> Vec<MachineModel> {
    let list = d.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
    list.iter()
        .map(|m| MachineModel {
            name: m.get("id").filter(|i| js::truthy(i)).map(js::text).unwrap_or_default(),
            ..Default::default()
        })
        .filter(|m| !m.name.is_empty())
        .collect()
}
