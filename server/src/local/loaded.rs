// The models that take this computer's memory now (Strata's, Ollama's, LM Studio's, and those let in a moment ago),
// whether one is at work, and taking one out of memory.
use super::Loaded;
use crate::ai::providers;
use crate::base::*;
use crate::shared::projects::RunState;
use crate::shared::types::ProviderKind;
use indexmap::IndexMap;
use std::cell::RefCell;
use std::time::Duration;

/// Another model is loaded and stays: the one asked for wasn't.
pub fn busy(why: impl Into<String>) -> Fail {
    Fail::kind("LocalBusy", why)
}

pub fn same(a: &str, b: &str) -> bool {
    let bare = |s: &str| {
        let s = s.to_lowercase();
        s.strip_suffix(":latest").map(str::to_string).unwrap_or(s)
    };
    bare(a) == bare(b)
}
/// JSON within 1.5 seconds; None when it isn't there or isn't 2xx.
pub async fn get_json(url: &str) -> Option<Value> {
    let r = client::http().get(url).timeout(Duration::from_millis(1500));
    let res = r.send().await.ok().filter(|r| r.status().is_success())?;
    let b = res.bytes().await.ok()?;
    serde_json::from_slice(&b).ok()
}
/// The names of the models an Ollama server has loaded.
pub fn names(ps: &Option<Value>) -> Vec<String> {
    let list = ps.as_ref().and_then(|p| p.get("models")).and_then(Value::as_array);
    list.into_iter()
        .flatten()
        .map(|m| m.get("name").filter(|n| js::truthy(n)).map(js::text).unwrap_or_default())
        .collect()
}

const LET_IN_MS: i64 = 60_000;
thread_local! {
    /// Models let in a moment ago, which their server may not list as loaded yet.
    pub static LET_IN: RefCell<IndexMap<String, (i64, Loaded)>> = RefCell::default();
}

/// The models that take this computer's memory now: what Strata serves or is starting, what Ollama and LM Studio have
/// loaded. (Embedding models are small and don't count.)
pub async fn loaded_local() -> Vec<Loaded> {
    let local: Vec<_> = providers().into_iter().filter(|p| p.local).collect();
    let each = local.iter().map(|p| async move {
        let names: Vec<String> = if p.id == "strata" {
            crate::strata::strata_now().await
        } else if p.id == "basalt" {
            crate::basalt::basalt_now().await
        } else if p.kind == ProviderKind::Ollama {
            let ps = get_json(&format!("{}/api/ps", p.base_url)).await;
            let list = ps.as_ref().and_then(|p| p.get("models")).and_then(Value::as_array);
            list.into_iter().flatten().filter_map(|m| m.get("name")?.as_str().map(str::to_string)).collect()
        } else if p.id == "lmstudio" {
            let base = p.base_url.strip_suffix("/v1").unwrap_or(&p.base_url);
            let all = get_json(&format!("{base}/api/v0/models")).await;
            let list = all.as_ref().and_then(|a| a.get("data")).and_then(Value::as_array);
            list.into_iter()
                .flatten()
                .filter(|m| m.get("state").and_then(Value::as_str) == Some("loaded"))
                .filter_map(|m| m.get("id")?.as_str().map(str::to_string))
                .collect()
        } else {
            vec![]
        };
        names
            .into_iter()
            .filter(|n| !n.is_empty() && !re!(r"(?i)embed").is_match(n))
            .map(|model| Loaded { provider_id: p.id.clone(), provider: p.name.clone(), model })
            .collect::<Vec<_>>()
    });
    let mut out: Vec<Loaded> = futures_util::future::join_all(each).await.into_iter().flatten().collect();
    let now = js::now();
    LET_IN.with_borrow_mut(|l| {
        l.retain(|_, (at, it)| {
            // (Once its server lists it, the server is believed: stopped there, it's gone here too.)
            let gone = now - *at > LET_IN_MS
                || out.iter().any(|x| x.provider_id == it.provider_id && same(&x.model, &it.model));
            !gone
        });
        out.extend(l.values().map(|(_, it)| it.clone()));
    });
    out
}

/// Why the model that's loaded can't be taken out now; "" when it can.
pub async fn in_use(l: &Loaded) -> String {
    let let_in =
        LET_IN.with_borrow(|x| x.values().any(|(_, it)| it.provider_id == l.provider_id && same(&it.model, &l.model)));
    if let_in {
        return "is just being loaded for something else".into();
    }
    if l.provider_id == "strata" {
        return crate::strata::strata_in_use().await;
    }
    if l.provider_id == "basalt" {
        return crate::basalt::basalt_in_use().await;
    }
    let prefix = format!("{}::", l.provider_id);
    let busy = crate::runs::run_states().iter().any(|r| {
        matches!(r.state, RunState::Working | RunState::Waiting)
            && r.model.as_deref().is_some_and(|m| m.starts_with(&prefix))
    });
    if busy { "is answering one of your chats".into() } else { String::new() }
}

/// Takes a model out of memory, and waits until it's out.
pub async fn unload(l: &Loaded) -> Res {
    LET_IN.with_borrow_mut(|x| x.shift_remove(&format!("{}::{}", l.provider_id, l.model)));
    if l.provider_id == "strata" {
        return crate::strata::stop_strata().await;
    }
    if l.provider_id == "basalt" {
        return crate::basalt::stop_basalt().await;
    }
    let Some(p) = providers().into_iter().find(|x| x.id == l.provider_id && x.kind == ProviderKind::Ollama) else {
        return Err(busy(format!(
            "{} is loaded in {}. Unload it there first: two models at once don't fit the graphics card.",
            l.model, l.provider
        )));
    };
    // (Ollama lets go of it once it has answered what it's at.)
    let body = json!({ "model": l.model, "keep_alive": 0 });
    let r = client::http().post(format!("{}/api/generate", p.base_url)).timeout(Duration::from_secs(60));
    let _ = r.header("Content-Type", "application/json").body(js::json(&body)).send().await;
    for _ in 0..60 {
        let ps = get_json(&format!("{}/api/ps", p.base_url)).await;
        if ps.is_none() || !names(&ps).iter().any(|n| same(n, &l.model)) {
            return Ok(());
        }
        sleep(500).await;
    }
    Err(busy(format!(
        "{} ({}) is still at work, so nothing else was loaded beside it. Try again when it's done.",
        l.model, l.provider
    )))
}
