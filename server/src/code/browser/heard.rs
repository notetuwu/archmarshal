// What the browser says by itself: the page loaded, its console, its requests.
use super::protocol::send;
use super::state::{Browser, short};
use crate::base::{go, js};
use serde_json::{Value, json};
use std::rc::Rc;

/// `x || ""` of a field, as text.
fn or_empty(v: &Value) -> String {
    if js::truthy(v) { js::text(v) } else { String::new() }
}
/// String(x).split("/").pop()
fn last_part(v: &Value) -> String {
    js::text(v).rsplit('/').next().unwrap_or("").to_string()
}
fn note(list: &mut Vec<String>, line: String) {
    if list.len() < 60 && !list.contains(&line) {
        list.push(line);
    }
}

pub fn heard(b: &Rc<Browser>, method: &str, p: &Value) {
    match method {
        "Page.loadEventFired" => {
            if let Some(done) = b.s.borrow_mut().on_load.take() {
                let _ = done.send(());
            }
        }
        "Page.frameNavigated" if !js::truthy(&p["frame"]["parentId"]) => {
            // (Another page: what the last one's console said is no longer about this one. What was said while this
            // one's own request ran stays.)
            let mut s = b.s.borrow_mut();
            s.url = or_empty(&p["frame"]["url"]);
            if js::truthy(&p["frame"]["id"]) {
                s.frame = js::text(&p["frame"]["id"]);
            }
        }
        "Page.javascriptDialogOpening" => {
            let kind = if js::truthy(&p["type"]) { js::text(&p["type"]) } else { "alert".into() };
            note(&mut b.s.borrow_mut().dialogs, format!("{kind}: {}", short(&or_empty(&p["message"]), 200)));
            let b = b.clone();
            go(async move {
                let _ = send(&b, "Page.handleJavaScriptDialog", json!({ "accept": true }), 10_000).await;
            });
        }
        "Runtime.consoleAPICalled" => {
            let args = p["args"].as_array().map(Vec::as_slice).unwrap_or_default();
            let said: Vec<String> = args
                .iter()
                .map(|a| match a.get("value") {
                    Some(Value::String(s)) => s.clone(),
                    Some(v) => js::json(v),
                    None if js::truthy(&a["description"]) => js::text(&a["description"]),
                    None => or_empty(&a["unserializableValue"]),
                })
                .collect();
            let mut s = b.s.borrow_mut();
            if p["type"] == "error" || p["type"] == "assert" {
                note(&mut s.errors, short(&said.join(" "), 300));
            } else if matches!(p["type"].as_str(), Some("log" | "info" | "warning" | "debug" | "table")) {
                // (So a page can tell a value it has: the last 30 lines.)
                s.logged.push(short(&said.join(" "), 600));
                let over = s.logged.len().saturating_sub(30);
                s.logged.drain(..over);
            }
        }
        "Runtime.exceptionThrown" => {
            let d = &p["exceptionDetails"];
            let at = if js::truthy(&d["url"]) {
                let line = d["lineNumber"].as_f64().unwrap_or(0.0);
                format!(" ({}:{})", last_part(&d["url"]), js::num(line + 1.0))
            } else {
                String::new()
            };
            let what = [&d["exception"]["description"], &d["text"]].into_iter().find(|v| js::truthy(v));
            let what = what.map_or_else(|| "An error".to_string(), js::text);
            let first = what.split('\n').next().unwrap_or("");
            note(&mut b.s.borrow_mut().errors, short(&format!("{first}{at}"), 300));
        }
        "Log.entryAdded" if p["entry"]["level"] == "error" && p["entry"]["source"] != "network" => {
            let e = &p["entry"];
            let text = if e.get("text").is_some() { js::text(&e["text"]) } else { "undefined".into() };
            let at = if js::truthy(&e["url"]) { format!(" ({})", last_part(&e["url"])) } else { String::new() };
            note(&mut b.s.borrow_mut().errors, short(&format!("{text}{at}"), 300));
        }
        "Network.requestWillBeSent" => {
            let mut s = b.s.borrow_mut();
            let id = js::text(&p["requestId"]);
            // (The page's own request starts a new page: the last one's errors aren't about it.)
            if p["type"] == "Document" && js::text(&p["frameId"]) == s.frame && !js::truthy(&p["redirectResponse"]) {
                s.doc = id.clone();
                s.status = 0;
                s.errors.clear();
                s.logged.clear();
                s.failed.clear();
                s.loading.clear();
            }
            // (A stream of events stays open for good: it isn't "still loading".)
            let url = or_empty(&p["request"]["url"]);
            if p["type"] != "EventSource" && !crate::re!(r"^(data|blob|about):").is_match(&url) {
                s.loading.insert(id, url);
            }
            s.last_net = js::now();
        }
        "Network.responseReceived" => {
            let mut s = b.s.borrow_mut();
            let status = js::number(&p["response"]["status"]);
            let status = if status.is_nan() { 0 } else { status as i64 };
            let id = js::text(&p["requestId"]);
            if id == s.doc {
                s.status = status;
            }
            // (A page without an icon of its own is no fault.)
            let url = js::text(&p["response"]["url"]);
            if status >= 400 && !crate::re!(r"/favicon\.ico$").is_match(&url) {
                note(&mut s.failed, format!("{status} {}", short(&url, 160)));
            }
            if p["type"] == "EventSource" {
                s.loading.remove(&id);
            }
            s.last_net = js::now();
        }
        "Network.loadingFinished" | "Network.loadingFailed" => {
            let mut s = b.s.borrow_mut();
            let url = s.loading.remove(&js::text(&p["requestId"]));
            s.last_net = js::now();
            let failed = method == "Network.loadingFailed" && !js::truthy(&p["canceled"]);
            if let Some(url) = url.filter(|u| failed && p["errorText"] != "net::ERR_ABORTED" && !u.is_empty()) {
                let why = if js::truthy(&p["errorText"]) { js::text(&p["errorText"]) } else { "failed".into() };
                let why = why.strip_prefix("net::ERR_").unwrap_or(&why).to_lowercase().replace('_', " ");
                note(&mut s.failed, format!("{why}: {}", short(&url, 160)));
            }
        }
        _ => {}
    }
}
