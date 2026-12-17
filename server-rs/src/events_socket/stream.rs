// One stream the page asked for over the socket: handed to the server's own handler with the socket's headers (so it's
// checked as any request is), and its events (SSE messages, or NDJSON lines) passed on as they come.
use super::Line;
use crate::base::signal::StopOnDrop;
use crate::base::{Rc, Req, Value, go, js, json};
use futures_util::StreamExt;
use http_body_util::BodyExt;
use std::net::SocketAddr;

/// The streams that may be carried.
pub fn carried(path: &str) -> bool {
    matches!(path, "/api/activity/events" | "/api/runs/watch" | "/api/loop/watch" | "/api/code/watch")
        || re!(r"^/api/runs/[^/]+/events$").is_match(path)
        || re!(r"^/api/voice/[^/]+/text$").is_match(path)
}

pub async fn pipe(line: Rc<Line>, id: i64, target: String, headers: Rc<http::HeaderMap>, peer: Option<SocketAddr>) {
    let Some(req) = Req::within(&target, (*headers).clone(), peer) else {
        return line.end(id, Some(400), Some("That request can't be read.".into()));
    };
    // (Gone when this is: the page took the stream away, or closed the socket.)
    let _guard = StopOnDrop(req.gone.clone());
    let res = match go(crate::http_api::handler(false)(Rc::new(req))).await {
        Ok(Ok(r)) => r,
        _ => return line.end(id, Some(500), Some("Something went wrong inside Archmarshal.".into())),
    };
    let status = res.status();
    if !status.is_success() {
        let mut body = Vec::new();
        let mut s = res.into_body().into_data_stream();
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
    let mut s = res.into_body().into_data_stream();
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
