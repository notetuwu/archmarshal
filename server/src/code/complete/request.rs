// What every way of asking shares: one suggestion asked for (a Job), the request itself, and the prompt for a chat.
use super::settings::{MARK, Size, sized};
use crate::ai::fetch_err;
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole, Provider};

pub struct Job {
    pub provider: Provider,
    pub model: String,
    pub name: String,
    pub language: String,
    pub before: String,
    pub after: String,
    pub size: Size,
    pub wake: bool,
    pub signal: Signal,
}

/// What a server said when it refused, in a line.
pub async fn failed(res: reqwest::Response) -> String {
    let (status, reason) = (res.status().as_u16(), res.status().canonical_reason().unwrap_or(""));
    let body = res.text().await.unwrap_or_default();
    match serde_json::from_str::<Value>(&body) {
        Ok(j) => {
            let e = if j.is_array() { &j[0]["error"] } else { &j["error"] };
            let said = match e {
                Value::String(s) => s.clone(),
                _ if js::truthy(&e["message"]) => js::text(&e["message"]),
                _ => body.clone(),
            };
            js::cut(&said, 300).to_string()
        }
        Err(_) if body.is_empty() => format!("{status} {reason}"),
        Err(_) => js::cut(&body, 300).to_string(),
    }
}
/// A JSON request to a model server, stopped with `signal`.
pub async fn post(url: &str, p: &Provider, body: &Value, signal: &Signal) -> Res<reqwest::Response> {
    let mut r = client::http().post(url).header("Content-Type", "application/json").body(js::json(body));
    for (k, v) in crate::ai::key_header(p.api_key.as_deref()) {
        r = r.header(k, v);
    }
    signal.race(r.send()).await?.map_err(fetch_err)
}
/// GET as JSON, for no longer than 1.5 s (and not past `signal`); None when that didn't work.
pub async fn look(url: &str, p: &Provider, signal: &Signal) -> Option<Value> {
    let s = signal.within(1500);
    let mut r = client::http().get(url);
    for (k, v) in crate::ai::key_header(p.api_key.as_deref()) {
        r = r.header(k, v);
    }
    let res = s.race(r.send()).await.ok()?.ok()?;
    s.race(res.json::<Value>()).await.ok()?.ok()
}

pub fn chat_messages(j: &Job) -> Vec<ModelMessage> {
    let system = format!(
        "You are the code completion of an editor. The user sends a file with the marker {MARK} where the cursor is. Answer with exactly the text that belongs at the marker, and nothing else: no explanation, no markdown fences, and nothing that already stands before or after the marker. {} Keep the file's indentation and style. If nothing belongs there, answer with an empty message.",
        sized(j.size).words
    );
    let lang = if j.language.is_empty() { String::new() } else { format!(" ({})", j.language) };
    let user = format!("File: {}{lang}\n\n{}{MARK}{}", j.name, j.before, j.after);
    vec![
        ModelMessage { role: ModelRole::System, content: system, ..Default::default() },
        ModelMessage { role: ModelRole::User, content: user, ..Default::default() },
    ]
}
