// An OpenRouter key's credit: what was spent and the cap, when one is set.
use crate::base::*;
use crate::shared::num;
use serde::Serialize;
use std::time::Duration;

#[derive(Clone, Debug, Serialize)]
#[serde(untagged)]
pub enum Credit {
    #[serde(rename_all = "camelCase")]
    Known {
        #[serde(serialize_with = "num::f")]
        used: f64,
        #[serde(serialize_with = "num::opt")]
        cap: Option<f64>,
        #[serde(serialize_with = "num::opt")]
        left: Option<f64>,
        free_tier: bool,
    },
    Note {
        note: String,
    },
}

/// The key's credit: spent, and the cap when one is set (in US dollars).
pub async fn openrouter(key: &str) -> Credit {
    openrouter_at("https://openrouter.ai/api/v1/key", key).await
}
pub async fn openrouter_at(url: &str, key: &str) -> Credit {
    let note = |s: String| Credit::Note { note: s };
    let r = client::http().get(url).bearer_auth(key).timeout(Duration::from_secs(10));
    let Ok(res) = r.send().await else { return note("OpenRouter couldn't be reached.".into()) };
    let status = res.status().as_u16();
    if !res.status().is_success() {
        return note(if status == 401 {
            "The key was refused.".into()
        } else {
            format!("OpenRouter answered {status}.")
        });
    }
    let Ok(j) = res.json::<Value>().await else { return note("OpenRouter couldn't be reached.".into()) };
    let d = j.get("data").filter(|d| js::truthy(d)).cloned().unwrap_or(json!({}));
    let used = d.get("usage").map_or(f64::NAN, js::number);
    Credit::Known {
        used: if used.is_nan() { 0.0 } else { used },
        cap: d.get("limit").and_then(Value::as_f64),
        left: d.get("limit_remaining").and_then(Value::as_f64),
        free_tier: d.get("is_free_tier") == Some(&Value::Bool(true)),
    }
}
