// The page's long-lived streams over one WebSocket (src/eventSocket.ts). A browser keeps at most six HTTP/1.1
// connections open to one address, across all its tabs; each stream (what's under way, the runs, the loops, each
// folder's changes, each chat being followed) held one, and with six of them open the next request (opening a chat)
// waited for ever. A WebSocket doesn't count against those six, and carries all of a tab's streams.
//
// The page says { t: "sub", id, url } and { t: "unsub", id }; it's told { t: "data", id, data } for each event (an SSE
// message's data, or a line of an NDJSON answer) and { t: "end", id, status?, error? } when the stream ends (status:
// it wasn't 2xx, with the error the answer gave).
//
// Each stream is asked of this server itself, without a network in between, with the headers the socket was opened with
// (Host, Origin, cookie, what a proxy put on): it's let in or refused by the same checks as if the page had asked it
// over HTTP, so the socket reaches nothing its page couldn't. Only the GET streams listed below.
// Parts: stream.rs (one stream, read and passed on); here the socket.
mod stream;

use crate::base::ws::{self, Message, Socket};
use crate::base::{Rc, Reply, Req, Value, js, json};
use futures_util::{SinkExt, StreamExt};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::net::SocketAddr;
use tokio::sync::mpsc;
use tokio::task::AbortHandle;

/// Headers of the socket's own request that aren't passed on to each stream.
const DROPPED: [&str; 8] =
    ["connection", "upgrade", "content-length", "transfer-encoding", "keep-alive", "te", "trailer", "proxy-connection"];
const MOST_STREAMS: usize = 64;

/// One socket's streams, and how it says something to the page.
pub(crate) struct Line {
    pub streams: RefCell<HashMap<i64, AbortHandle>>,
    pub tx: mpsc::UnboundedSender<Message>,
}
impl Line {
    pub fn say(&self, m: &Value) {
        let _ = self.tx.send(Message::text(js::json(m)));
    }
    /// The stream ended: the page is told, unless it was taken away already.
    pub fn end(&self, id: i64, status: Option<u16>, error: Option<String>) {
        if self.streams.borrow_mut().remove(&id).is_none() {
            return;
        }
        let mut m = json!({ "t": "end", "id": id });
        if let Some(s) = status {
            m["status"] = s.into();
        }
        if let Some(e) = error {
            m["error"] = e.into();
        }
        self.say(&m);
    }
}

/// The WebSocket of /api/events/ws (the server has checked the request may use the API).
pub fn events_upgrade(req: &Rc<Req>) -> Reply {
    let mut headers = http::HeaderMap::new();
    for (k, v) in &req.headers {
        if !DROPPED.contains(&k.as_str()) && !k.as_str().starts_with("sec-websocket-") {
            headers.append(k.clone(), v.clone());
        }
    }
    headers.insert(http::header::ACCEPT, http::HeaderValue::from_static("text/event-stream, application/x-ndjson"));
    let peer = req.peer;
    ws::open(req, move |s| serve(s, Rc::new(headers), peer))
}

async fn serve(socket: Socket, headers: Rc<http::HeaderMap>, peer: Option<SocketAddr>) {
    let (mut sink, mut from) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel();
    let line = Rc::new(Line { streams: RefCell::default(), tx });
    // (A ping now and then: whatever is in between keeps a quiet socket open, and a page that's gone is noticed.)
    let alive = Cell::new(true);
    let mut beat = tokio::time::interval(std::time::Duration::from_secs(25));
    beat.tick().await;
    loop {
        tokio::select! {
            m = from.next() => match m {
                Some(Ok(Message::Text(t))) => heard(&line, &t, &headers, peer),
                Some(Ok(Message::Pong(_))) => alive.set(true),
                Some(Ok(_)) => {}
                _ => break,
            },
            Some(m) = rx.recv() => {
                if sink.send(m).await.is_err() {
                    break;
                }
            }
            _ = beat.tick() => {
                if !alive.get() {
                    break;
                }
                alive.set(false);
                let _ = sink.send(Message::Ping(Default::default())).await;
            }
        }
    }
    for (_, s) in line.streams.borrow_mut().drain() {
        s.abort();
    }
}

/// What the page said.
fn heard(line: &Rc<Line>, raw: &str, headers: &Rc<http::HeaderMap>, peer: Option<SocketAddr>) {
    let Ok(m) = serde_json::from_str::<Value>(raw) else { return };
    let id = js::number(m.get("id").unwrap_or(&Value::Null));
    if !(id.fract() == 0.0 && id > 0.0 && id <= 9_007_199_254_740_991.0) {
        return;
    }
    let id = id as i64;
    let t = m.get("t").and_then(Value::as_str).unwrap_or("");
    if t == "unsub" {
        if let Some(s) = line.streams.borrow_mut().remove(&id) {
            s.abort();
        }
        return;
    }
    if t != "sub" || line.streams.borrow().contains_key(&id) {
        return;
    }
    let url = m.get("url").and_then(Value::as_str).unwrap_or("");
    let p = (url.starts_with('/') && !url.starts_with("//"))
        .then(|| url::Url::parse(&format!("http://localhost{url}")).ok())
        .flatten()
        .filter(|p| stream::carried(p.path()));
    let Some(p) = p else {
        return line.say(&json!({ "t": "end", "id": id, "status": 404, "error": "Not a stream." }));
    };
    if line.streams.borrow().len() >= MOST_STREAMS {
        return line.say(&json!({ "t": "end", "id": id, "status": 429, "error": "Too many streams." }));
    }
    let target = match p.query() {
        Some(q) => format!("{}?{q}", p.path()),
        None => p.path().to_string(),
    };
    let task = crate::base::go(stream::pipe(line.clone(), id, target, headers.clone(), peer));
    line.streams.borrow_mut().insert(id, task.abort_handle());
}
