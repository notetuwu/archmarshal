// The share server's HTTP itself, in the front's process: each connection Archmarshal hands over (over the pipes:
// wire/), with what holds for every answer and the limits on connections. What it answers is guest/'s. (Archmarshal
// listens on 127.0.0.1 only and passes the bytes on: front.rs.)
use super::guest::handle::handle_share_request;
use super::guest::link::Link;
use super::guest::send::Ctx;
use super::limits::{LIMITS, client_of};
use crate::base::reply::{Body, whole};
use crate::base::signal::StopOnDrop;
use crate::base::*;
use hyper::body::{Frame, Incoming, SizeHint};
use hyper_util::rt::{TokioIo, TokioTimer};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::pin::Pin;
use std::task::{Context, Poll};
use std::time::Duration;

/// A header on every answer of the share server, so the Funnel setup can tell it answers at the public address and not
/// something else Tailscale serves (funnel/'s reaches).
pub const SHARE_MARK: &str = "X-Archmarshal-Share";

thread_local! {
    /// Requests under way, by visitor (LIMITS.at_once).
    static AT_ONCE: RefCell<HashMap<String, usize>> = RefCell::new(HashMap::new());
}
/// An answer's body, which tells the request it's through when it's dropped (sent, or nobody is there any more).
struct Sending(Body, #[allow(dead_code)] StopOnDrop);
impl hyper::body::Body for Sending {
    type Data = bytes::Bytes;
    type Error = std::io::Error;
    fn poll_frame(self: Pin<&mut Self>, cx: &mut Context) -> Poll<Option<Result<Frame<bytes::Bytes>, std::io::Error>>> {
        Pin::new(&mut self.get_mut().0).poll_frame(cx)
    }
    fn is_end_stream(&self) -> bool {
        self.0.is_end_stream()
    }
    fn size_hint(&self) -> SizeHint {
        self.0.size_hint()
    }
}

/// Every answer: no guessing at types, no referrer sent on, not framed and never opened by another site's page, no
/// access to camera, microphone or place, and — on the public address — HTTPS only. A route may set a looser
/// Content-Security-Policy for itself: the page, a file.
fn dress(r: &mut Reply, public: bool) {
    let h = r.headers_mut();
    let mut put = |k: &'static str, v: &'static str| {
        if !h.contains_key(k) {
            h.insert(k, http::HeaderValue::from_static(v));
        }
    };
    put("x-archmarshal-share", "1");
    put("x-content-type-options", "nosniff");
    put("referrer-policy", "no-referrer");
    put("x-frame-options", "SAMEORIGIN");
    put("cross-origin-opener-policy", "same-origin");
    put("cross-origin-resource-policy", "same-origin");
    put("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    put("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    if public {
        put("strict-transport-security", "max-age=31536000");
    }
}
fn one_less(client: &str) {
    AT_ONCE.with_borrow_mut(|m| {
        let left = m.get(client).copied().unwrap_or(1).saturating_sub(1);
        if left > 0 {
            m.insert(client.to_string(), left);
        } else {
            m.remove(client);
        }
    });
}

/// One request: its limits, then guest/'s answer.
async fn respond(
    r: http::Request<Incoming>,
    peer: Option<SocketAddr>,
    link: Rc<Link>,
    conn: Rc<Conn>,
) -> http::Response<Sending> {
    let forwarded = r.headers().get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let client = client_of(peer, &forwarded);
    let public =
        re!(r"(?i)\.ts\.net(:\d+)?$").is_match(r.headers().get("host").and_then(|v| v.to_str().ok()).unwrap_or(""));
    let has_body = r.headers().get("content-length").is_some_and(|v| v.as_bytes() != b"0")
        || r.headers().contains_key("transfer-encoding");
    let now = AT_ONCE.with_borrow_mut(|m| {
        let n = m.entry(client.clone()).or_default();
        *n += 1;
        *n
    });
    conn.busy.set(conn.busy.get() + 1);
    let cx = Ctx {
        client: client.clone(),
        dawdle: Rc::default(),
        body_done: Rc::new(Cell::new(!has_body)),
        cut: conn.cut.clone(),
    };
    let mut reply = if now > LIMITS.at_once {
        let b = r#"{"error":"Too many requests. Wait a minute."}"#;
        whole(429, &[("Content-Type", "application/json"), ("Retry-After", "10")], b)
    } else {
        match Req::new(r, peer) {
            None => whole(400, &[("Content-Type", "application/json")], r#"{"error":"That isn't an address."}"#),
            Some(req) => {
                let req = Rc::new(req);
                // (A body that doesn't arrive ends the request — only a signed-in guest's upload may take its time;
                // and no request takes more than two hours.)
                let (gone, c2) = (req.gone.clone(), cx.clone());
                go(async move {
                    if gone.race(sleep(LIMITS.body_ms)).await.is_ok() && !c2.body_done.get() && !c2.dawdle.get() {
                        c2.cut.abort("slow");
                    }
                    if gone.race(sleep(2 * 3_600_000)).await.is_ok() {
                        c2.cut.abort("long");
                    }
                });
                let (gone, conn2, client2, req2) = (req.gone.clone(), conn.clone(), client.clone(), req.clone());
                go(async move {
                    gone.wait().await;
                    // (Answered before its body was all here, a refusal: a second to read the answer — what still
                    // comes meanwhile is read and dropped, as Node does —, then the connection is cut. It counts as
                    // theirs until then.)
                    if has_body {
                        let mut rest = req2.stream();
                        let whole = tokio::time::timeout(std::time::Duration::from_secs(1), async {
                            loop {
                                match futures_util::StreamExt::next(&mut rest).await {
                                    Some(Ok(_)) => {}
                                    Some(Err(_)) => break false,
                                    None => break true,
                                }
                            }
                        });
                        if !matches!(whole.await, Ok(true)) {
                            conn2.cut.abort("refused");
                        }
                    }
                    drop(req2);
                    conn2.busy.set(conn2.busy.get() - 1);
                    conn2.moved.set(js::now());
                    one_less(&client2);
                });
                let guard = StopOnDrop(req.gone.clone());
                let mut reply = handle_share_request(req, link, cx).await;
                dress(&mut reply, public);
                return reply.map(|b| Sending(b, guard));
            }
        }
    };
    conn.busy.set(conn.busy.get() - 1);
    one_less(&client);
    dress(&mut reply, public);
    reply.map(|b| Sending(b, StopOnDrop(Signal::new())))
}

/// One connection's state: requests under way, when anything last came, and its end.
pub struct Conn {
    pub busy: Cell<usize>,
    pub moved: Rc<Cell<i64>>,
    pub cut: Signal,
}
/// Answers one connection, whatever it comes over. `leaving`: another takes over, so this one finishes what's under way.
pub fn serve_connection<I>(io: I, peer: Option<SocketAddr>, link: Rc<Link>, conn: Rc<Conn>, leaving: Signal)
where
    I: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + 'static,
{
    go(async move {
        let (l, c) = (link.clone(), conn.clone());
        let service = hyper::service::service_fn(move |r| {
            let (l, c) = (l.clone(), c.clone());
            async move { Ok::<_, std::convert::Infallible>(respond(r, peer, l, c).await) }
        });
        // (Slow or idle connections can't pile up: the headers must come within twenty seconds, an idle connection closes
        // after five, and at most sixty headers.)
        let mut http = hyper::server::conn::http1::Builder::new();
        http.timer(TokioTimer::new())
            .header_read_timeout(Duration::from_secs(20))
            .max_headers(60)
            .max_buf_size(64 << 10);
        let mut served = std::pin::pin!(http.serve_connection(TokioIo::new(io), service));
        let idle = {
            let c = conn.clone();
            every(1000, move || {
                if c.busy.get() == 0 && js::now() - c.moved.get() > 5000 {
                    c.cut.abort("idle");
                }
            })
        };
        let (mut done, mut asked) = (false, false);
        while !done {
            tokio::select! {
                _ = served.as_mut() => done = true,
                () = conn.cut.wait() => done = true,
                () = leaving.wait(), if !asked => {
                    asked = true;
                    served.as_mut().graceful_shutdown();
                }
            }
        }
        idle.stop();
    });
}
