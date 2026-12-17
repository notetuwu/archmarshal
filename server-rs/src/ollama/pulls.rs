// Downloading a model with Ollama in the background, keeping its progress in plain words.
use super::common::ollama;
use crate::base::*;
use futures_util::StreamExt;
use indexmap::IndexMap;
use serde::Serialize;
use std::cell::RefCell;

#[derive(Clone, Debug, Serialize)]
pub struct Pull {
    pub name: String,
    pub status: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub total: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub completed: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub done: bool,
    pub started: i64,
    #[serde(skip)]
    pub abort: Signal,
}
thread_local! {
    pub static PULLS: RefCell<IndexMap<String, Rc<RefCell<Pull>>>> = RefCell::default();
}
/// The downloads as the page is told of them.
pub fn pull_views() -> Vec<Pull> {
    PULLS.with_borrow(|p| p.values().map(|p| p.borrow().clone()).collect())
}
pub fn pull_view(name: &str) -> Option<Pull> {
    PULLS.with_borrow(|p| p.get(name).map(|p| p.borrow().clone()))
}
/// The download of a model that isn't through yet.
pub fn pulling() -> Option<String> {
    PULLS.with_borrow(|p| p.values().find(|p| !p.borrow().done).map(|p| p.borrow().name.clone()))
}
pub fn cancel(name: &str) {
    if let Some(p) = PULLS.with_borrow(|p| p.get(name).cloned()) {
        let s = p.borrow().abort.clone();
        s.abort("This operation was aborted");
    }
}

/// Ollama's steps in plain words ("pulling 797b70c4edf8" is a download).
fn friendly(status: &str) -> String {
    if status.starts_with("pulling manifest") {
        "Getting ready…"
    } else if status.starts_with("pulling ") {
        "Downloading…"
    } else if status.starts_with("verifying") {
        "Checking the download…"
    } else if status.starts_with("writing") || status.starts_with("removing") {
        "Finishing…"
    } else if status == "success" {
        "Installed"
    } else {
        status
    }
    .to_string()
}

/// Downloads a model with Ollama, keeping its progress; it carries on when the settings are closed.
pub fn pull(name: &str) {
    let p = Rc::new(RefCell::new(Pull {
        name: name.into(),
        status: "Starting…".into(),
        total: 0.0,
        completed: 0.0,
        error: None,
        done: false,
        started: js::now(),
        abort: Signal::new(),
    }));
    PULLS.with_borrow_mut(|all| all.insert(name.into(), p.clone()));
    let name = name.to_string();
    go(async move {
        let signal = p.borrow().abort.clone();
        let r = signal.race(follow(&name, &p, &signal)).await.and_then(|r| r);
        {
            let mut q = p.borrow_mut();
            match r {
                Ok(()) => {
                    q.status = "Installed".into();
                    q.completed = q.total;
                }
                Err(e) => {
                    let why = if signal.aborted() {
                        "Cancelled".into()
                    } else {
                        e.message.trim_start_matches("Ollama: ").to_string()
                    };
                    q.error = Some(why);
                }
            }
            q.done = true;
        }
        after(10 * 60_000, move || {
            PULLS.with_borrow_mut(|all| {
                if all.get(&name).is_some_and(|x| Rc::ptr_eq(x, &p)) {
                    all.shift_remove(&name);
                }
            })
        });
    });
}
async fn follow(name: &str, p: &RefCell<Pull>, signal: &Signal) -> Res {
    let body = json!({ "model": name, "stream": true });
    let res = ollama("/api/pull", "POST", Some(&body), 0, Some(signal)).await?;
    let mut lines = crate::ai::lines(res);
    while let Some(line) = lines.next().await {
        let ev: Value = serde_json::from_str(&line?).map_err(|e| Fail::new(e.to_string()))?;
        if let Some(e) = ev.get("error").filter(|e| js::truthy(e)) {
            bail!("{}", js::text(e));
        }
        let mut q = p.borrow_mut();
        let status = friendly(ev.get("status").and_then(Value::as_str).unwrap_or(""));
        if !status.is_empty() {
            q.status = status;
        }
        if let Some(t) = ev.get("total").filter(|t| js::truthy(t)) {
            q.total = js::number(t);
            q.completed = ev.get("completed").map_or(0.0, js::number);
            if q.completed.is_nan() {
                q.completed = 0.0;
            }
        }
    }
    Ok(())
}
