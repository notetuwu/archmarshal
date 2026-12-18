// How the models and settings tools (models/, settings/) reach the rest of Archmarshal: its own routes (asked over
// the loopback, so a route that reads a request body is used as the page uses it), the page of the chat that asks
// (through its turn's events), the model list, and the local model servers' state. One value, so a test puts stubs in
// its place (`set_reach`) and nothing of Strata or Ollama is started, stopped or asked.
use crate::base::*;
use crate::shared::projects::ChatRun;
use crate::shared::types::{ChatEvent, ModelList};
use std::cell::RefCell;

/// A route's answer: its status and JSON (null when it wasn't JSON).
#[derive(Clone, Debug)]
pub struct RouteAnswer {
    pub status: u16,
    pub body: Value,
}
/// A model Ollama has loaded.
#[derive(Clone, Debug, Default)]
pub struct Loaded {
    pub name: String,
    pub vram: f64,
    pub size: f64,
    pub context: f64,
}

pub struct Reach {
    pub route: Rc<dyn Fn(&str, &str, Option<Value>) -> Soon<Res<RouteAnswer>>>,
    /// Tells the page of the chat that asks (its turn's events). False: no turn of it runs, so no page hears it.
    pub tell_page: Rc<dyn Fn(&str, ChatEvent) -> bool>,
    pub models: Rc<dyn Fn() -> Soon<ModelList>>,
    /// What each chat is doing (which work with which model right now).
    pub runs: Rc<dyn Fn() -> Vec<ChatRun>>,
    pub ollama_loaded: Rc<dyn Fn() -> Soon<Option<Vec<Loaded>>>>,
    pub strata_context: Rc<dyn Fn() -> Soon<f64>>,
}

thread_local! {
    static REACH: RefCell<Option<Rc<Reach>>> = const { RefCell::new(None) };
}
pub fn reach() -> Rc<Reach> {
    if let Some(r) = REACH.with_borrow(Clone::clone) {
        return r;
    }
    let r = Rc::new(real());
    REACH.set(Some(r.clone()));
    r
}
/// For tests: stubs in its place.
#[cfg(test)]
pub fn set_reach(r: Reach) {
    REACH.set(Some(Rc::new(r)));
}

fn real() -> Reach {
    Reach {
        route: Rc::new(|m, p, b| {
            let (m, p) = (m.to_string(), p.to_string());
            Box::pin(route(m, p, b))
        }),
        tell_page: Rc::new(crate::runs::tell_turn),
        models: Rc::new(|| Box::pin(crate::ai::list_models())),
        runs: Rc::new(crate::runs::run_states),
        ollama_loaded: Rc::new(|| Box::pin(ollama_loaded())),
        strata_context: Rc::new(|| Box::pin(strata_context())),
    }
}

async fn route(method: String, p: String, body: Option<Value>) -> Res<RouteAnswer> {
    let port = crate::share::api_port();
    if port == 0 {
        bail!("Archmarshal's server isn't listening yet.");
    }
    let m = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| fail!("{e}"))?;
    let mut r = client::http().request(m, format!("http://127.0.0.1:{port}{p}"));
    if let Some(b) = body {
        r = r.header("Content-Type", "application/json").body(b.to_string());
    }
    // (Stopping Strata's model can take a few minutes: Strata waits for it to let go of the card.)
    let r = r.timeout(std::time::Duration::from_millis(240_000)).send().await?;
    let status = r.status().as_u16();
    let body = r.json::<Value>().await.unwrap_or(Value::Null);
    Ok(RouteAnswer { status, body })
}

/// What Ollama has loaded now (its /api/ps): never starts it.
async fn ollama_loaded() -> Option<Vec<Loaded>> {
    let url = format!("{}/api/ps", crate::store::read_settings().ai.ollama_url);
    let d = client::get_json(&url, 1500).await.ok()?;
    let list = d.get("models").and_then(Value::as_array).cloned().unwrap_or_default();
    let n = |v: Option<&Value>| v.map(js::number).filter(|x| x.is_finite()).unwrap_or(0.0);
    Some(
        list.iter()
            .map(|m| Loaded {
                name: js::text(m.get("name").unwrap_or(&Value::Null)),
                vram: n(m.get("size_vram")),
                size: n(m.get("size")),
                context: n(m.get("context_length")),
            })
            .collect(),
    )
}

/// The context Strata's served model runs with (0: none, or it doesn't say). Never starts it.
async fn strata_context() -> f64 {
    let url = format!("{}/health", crate::store::read_settings().ai.strata_url);
    match client::get_json(&url, 800).await {
        Ok(d) => d.get("max_context").map(js::number).filter(|x| x.is_finite()).unwrap_or(0.0),
        Err(_) => 0.0,
    }
}
