// One stream the page asked for over the socket: asked of this server over the loopback with the socket's headers,
// and its events (SSE messages, or NDJSON lines) passed on as they come.
use super::Line;
use crate::base::{Rc, Value, js, json};
use futures_util::StreamExt;
use std::sync::LazyLock;

/// The streams that may be carried.
pub fn carried(path: &str) -> bool {
    matches!(path, "/api/activity/events" | "/api/runs/watch" | "/api/loop/watch" | "/api/code/watch")
        || re!(r"^/api/runs/[^/]+/events$").is_match(path)
        || re!(r"^/api/voice/[^/]+/text$").is_match(path)
}

/// (This server itself: never through a proxy, and no redirects.)
static LOOPBACK: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().expect("a client")
});

pub async fn pipe(line: Rc<Line>, id: i64, target: String, headers: Rc<http::HeaderMap>, port: u16) {
    let asked = LOOPBACK.get(format!("http://127.0.0.1:{port}{target}")).headers((*headers).clone()).send().await;
    let res = match asked {
        Ok(r) => r,
        Err(e) => return line.end(id, Some(502), Some(crate::base::Fail::from(e).message)),
    };
    let status = res.status();
    if !status.is_success() {
        let mut body = Vec::new();
        let mut s = res.bytes_stream();
        while let Some(Ok(c)) = s.next().await {
            if body.len() < 65536 {
                body.extend_from_slice(&c);
            }
        }
        let body = String::from_utf8_lossy(&body);
        let error = match serde_json::from_str::<Value>(&body) {
            Ok(v) => v.get("error").filter(|e| js::truthy(e)).map(js::text).unwrap_or_default(),
            Err(_) => js::cut(&body, 300).to_string(),
        };
        let error = if error.is_empty() {
            format!("{} {}", status.as_u16(), status.canonical_reason().unwrap_or("")).trim().to_string()
        } else {
            error
        };
        return line.end(id, Some(status.as_u16()), Some(error));
    }
    let sse =
        res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").starts_with("text/event-stream");
    let (mut buf, mut data) = (Vec::<u8>::new(), Vec::<String>::new());
    let say = |d: String| line.say(&json!({ "t": "data", "id": id, "data": d }));
    let mut s = res.bytes_stream();
    while let Some(Ok(c)) = s.next().await {
        buf.extend_from_slice(&c);
        while let Some(nl) = buf.iter().position(|b| *b == b'\n') {
            let raw: Vec<u8> = buf.drain(..=nl).collect();
            let text = String::from_utf8_lossy(&raw[..nl]);
            let l = text.strip_suffix('\r').unwrap_or(&text);
            if !sse {
                if !js::trim(l).is_empty() {
                    say(l.to_string());
                }
                continue;
            }
            // (Server-sent events: "data:" lines make one message, a blank line sends it, ":" is a comment.)
            if l.is_empty() {
                if !data.is_empty() {
                    say(data.join("\n"));
                }
                data.clear();
            } else if let Some(d) = l.strip_prefix("data:") {
                data.push(d.strip_prefix(' ').unwrap_or(d).to_string());
            }
        }
    }
    let rest = String::from_utf8_lossy(&buf);
    if !sse && !js::trim(&rest).is_empty() {
        say(rest.into_owned());
    }
    line.end(id, None, None);
}
