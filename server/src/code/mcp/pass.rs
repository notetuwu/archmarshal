// Between the harness and a model on this computer: /mcp/<token>/model/… is passed on to the model's own server as
// it is, but for what the model is asked (POST /v1/messages), where its thinking of long ago is left out. The harness
// sends every thought the model ever had in the chat back with each question, and a local server reads all of it
// again as part of the conversation. Measured on 2026-12-18, 17 minutes into a build with Qwen4 on Strata: 85,000 of
// the 157,000 tokens before each step were its own old thinking, and it wrote at 80 tokens a second where it writes
// 200 with a short conversation. What it did and said stays; only thinking far back goes, and the pictures of the
// page from far back with it.
use super::common::Token;
use crate::base::reply::pipe;
use crate::base::*;
use futures_util::StreamExt;

/// Characters of thinking that stay at least: the latest. What's older is dropped a step of as many at a time, whole
/// messages from the start, so the conversation's beginning reads the same for a long while: the server keeps what
/// it has read and reads again only from where a conversation differs.
const KEEP: usize = 48_000;

fn thinking(block: &Value) -> usize {
    match block["type"].as_str() {
        Some("thinking") => block["thinking"].as_str().map_or(0, str::len),
        Some("redacted_thinking") => block["data"].as_str().map_or(0, str::len),
        _ => 0,
    }
}
fn of(message: &Value) -> usize {
    message["content"].as_array().map_or(0, |blocks| blocks.iter().map(thinking).sum())
}

/// Leaves out the thinking of the earliest messages of a question to the model; how many characters went.
pub fn lighten(body: &mut Value) -> usize {
    let Some(messages) = body["messages"].as_array_mut() else { return 0 };
    let total: usize = messages.iter().map(of).sum();
    if total < 2 * KEEP {
        return 0;
    }
    let most = (total - KEEP) / KEEP * KEEP;
    let mut gone = 0;
    for m in messages.iter_mut() {
        let n = of(m);
        if n == 0 {
            continue;
        }
        // (Never more than the step: one long thought, a plan, isn't dropped while it's among the latest.)
        if gone + n > most {
            break;
        }
        gone += n;
        if let Some(blocks) = m["content"].as_array_mut() {
            blocks.retain(|b| thinking(b) == 0 && b["type"] != "thinking");
            if blocks.is_empty() {
                blocks.push(json!({ "type": "text", "text": "…" }));
            }
        }
    }
    gone
}

/// Pictures of the page that stay at least: the latest. Older ones go a step of as many at a time, as the thinking
/// does: a page that was changed since doesn't look like its old picture any more, and each takes its room at every
/// step (35 pictures stood in a build of 25 minutes).
const PICTURES: usize = 6;
const WAS: &str = "(A picture taken earlier stood here. It isn't kept any longer: take a new one to see the page.)";

/// Leaves out the earliest pictures of a question to the model; how many went.
pub fn fewer_pictures(body: &mut Value) -> usize {
    let Some(messages) = body["messages"].as_array_mut() else { return 0 };
    let blocks = messages.iter_mut().filter_map(|m| m["content"].as_array_mut()).flatten();
    let mut pictures: Vec<&mut Value> = blocks.filter(|b| b["type"] == "image").collect();
    if pictures.len() < 2 * PICTURES {
        return 0;
    }
    let most = (pictures.len() - PICTURES) / PICTURES * PICTURES;
    for p in pictures.iter_mut().take(most) {
        **p = json!({ "type": "text", "text": WAS });
    }
    most
}

/// What the harness asks the model's server, passed on. None: this run's model isn't on this computer.
pub async fn pass(t: &Rc<Token>, req: &Rc<Req>, rest: &str) -> Handled {
    let Some(at) = t.model_at.clone() else { return Ok(None) };
    let query = req.target.split_once('?').map_or(String::new(), |(_, q)| format!("?{q}"));
    let url = format!("{}/{rest}{query}", at.trim_end_matches('/'));
    let mut body = req.bytes(400_000_000).await?;
    if req.method() == "POST" && rest == "v1/messages" {
        // (Megabytes with its pictures: read and written again off the main thread.)
        body = heavy(move || {
            let Ok(mut v) = serde_json::from_slice::<Value>(&body) else { return body };
            if lighten(&mut v) + fewer_pictures(&mut v) == 0 {
                return body;
            }
            serde_json::to_vec(&v).map_or(body, bytes::Bytes::from)
        })
        .await?;
    }
    let method = reqwest::Method::from_bytes(req.method().as_bytes()).unwrap_or(reqwest::Method::POST);
    let mut ask = client::http().request(method, url);
    for name in ["content-type", "accept", "authorization", "x-api-key", "anthropic-version", "anthropic-beta"] {
        if let Some(v) = req.head(name) {
            ask = ask.header(name, v);
        }
    }
    let res = match t.stop.race(ask.body(body).send()).await {
        Ok(Ok(res)) => res,
        _ => return Ok(Some(reply::whole(502, &[], "The model's server isn't answering."))),
    };
    let kind = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("application/json");
    let headers = [("content-type", kind.to_string()), ("cache-control", "no-cache".to_string())];
    let headers: Vec<(&str, &str)> = headers.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let status = res.status().as_u16();
    Ok(Some(pipe(status, &headers, None, res.bytes_stream().map(|c| c.map_err(Fail::from)))))
}
