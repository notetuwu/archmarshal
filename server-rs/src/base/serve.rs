// A small HTTP server: every request is answered in a task of its own, which goes on when whoever asked goes away (as it
// did in Node); `Req::gone` says when they have.
use super::reply::{Body, Reply, whole};
use super::signal::StopOnDrop;
use super::{Req, Res, Signal, Soon, go};
use http::Request;
use hyper::body::{Frame, Incoming, SizeHint};
use hyper::service::service_fn;
use hyper_util::rt::{TokioIo, TokioTimer};
use std::cell::Cell;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll};
use std::time::Duration;
use tokio::net::TcpListener;

pub type Handler = Rc<dyn Fn(Rc<Req>) -> Soon<Reply>>;

/// Listens on `from` of this computer, or the next port after it that's free (at most `tries` further).
pub async fn listen_free(from: u16, tries: u16) -> Res<(TcpListener, u16)> {
    let mut port = from;
    loop {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(l) => {
                let at = l.local_addr()?.port();
                return Ok((l, at));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse && port < from.saturating_add(tries) => port += 1,
            Err(e) => return Err(e.into()),
        }
    }
}

#[derive(Clone)]
pub struct Server {
    stop: Signal,
    cut: Signal,
    open: Rc<Cell<usize>>,
}
impl Server {
    pub fn start(listener: TcpListener, handler: Handler) -> Server {
        let s = Server { stop: Signal::new(), cut: Signal::new(), open: Rc::default() };
        let me = s.clone();
        go(async move {
            loop {
                let Ok(next) = me.stop.race(listener.accept()).await else { return };
                let Ok((socket, peer)) = next else {
                    super::sleep(20).await;
                    continue;
                };
                let _ = socket.set_nodelay(true);
                me.connection(TokioIo::new(socket), Some(peer), handler.clone());
            }
        });
        s
    }
    /// Answers one connection, whatever it comes over.
    pub fn connection<I>(&self, io: I, peer: Option<SocketAddr>, handler: Handler)
    where
        I: hyper::rt::Read + hyper::rt::Write + Unpin + Send + 'static,
    {
        let me = self.clone();
        me.open.set(me.open.get() + 1);
        go(async move {
            let service = service_fn(move |r: Request<Incoming>| answer(r, peer, handler.clone()));
            let mut http = hyper::server::conn::http1::Builder::new();
            http.timer(TokioTimer::new()).header_read_timeout(Duration::from_secs(60)).max_buf_size(64 << 10);
            let mut conn = std::pin::pin!(http.serve_connection(io, service).with_upgrades());
            let mut leaving = false;
            loop {
                tokio::select! {
                    _ = conn.as_mut() => break,
                    () = me.cut.wait() => break,
                    () = me.stop.wait(), if !leaving => {
                        leaving = true;
                        conn.as_mut().graceful_shutdown();
                    }
                }
            }
            me.open.set(me.open.get() - 1);
        });
    }
    /// Takes no more connections; those open finish what they're at.
    pub fn close(&self) {
        self.stop.abort("closed");
    }
    /// And cuts those that are open.
    pub fn cut(&self) {
        self.close();
        self.cut.abort("closed");
    }
    /// How many connections are open.
    pub fn open(&self) -> usize {
        self.open.get()
    }
}

/// An answer's body, which tells the request it's through when it's dropped (sent, or nobody is there any more).
pub struct Sent(Body, #[allow(dead_code)] StopOnDrop);
impl hyper::body::Body for Sent {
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

async fn answer(
    r: Request<Incoming>,
    peer: Option<SocketAddr>,
    handler: Handler,
) -> Result<http::Response<Sent>, Infallible> {
    let bad = |status, text: &str| whole(status, &[("content-type", "application/json")], text.to_string());
    let Some(req) = Req::new(r, peer) else {
        let r = bad(400, r#"{"error":"That request can't be read."}"#);
        return Ok(r.map(|b| Sent(b, StopOnDrop(Signal::new()))));
    };
    let guard = StopOnDrop(req.gone.clone());
    let reply = go(handler(Rc::new(req))).await;
    let reply = reply
        .ok()
        .and_then(Result::ok)
        .unwrap_or_else(|| bad(500, r#"{"error":"Something went wrong inside Archmarshal."}"#));
    Ok(reply.map(|b| Sent(b, guard)))
}

#[cfg(test)]
mod tests {
    use super::super::{after, client, js, reply, sleep, task, ws};
    use super::*;
    use futures_util::{SinkExt, StreamExt};

    #[test]
    fn answers_streams_and_sockets() {
        task::run(async {
            let (l, port) = listen_free(19_300, 200).await.unwrap();
            let left = Rc::new(Cell::new(false));
            let l2 = left.clone();
            let server = Server::start(
                l,
                Rc::new(move |req| {
                    let left = l2.clone();
                    Box::pin(async move {
                        match req.path() {
                            "/echo" => reply::json(200, &req.json().await.unwrap()),
                            "/panic" => panic!("on purpose"),
                            "/ws" => ws::open(&req, |mut s| async move {
                                while let Some(Ok(m)) = s.next().await {
                                    let _ = s.send(m).await;
                                }
                            }),
                            _ => {
                                let (out, r) = reply::events();
                                out.event(&serde_json::json!({"n": 1}));
                                go(async move {
                                    req.gone.wait().await;
                                    left.set(true);
                                    drop(out);
                                });
                                r
                            }
                        }
                    })
                }),
            );
            let at = |p: &str| format!("http://127.0.0.1:{port}{p}");
            let sent = serde_json::json!({"b": 1, "a": [2]});
            let r = client::http().post(at("/echo")).json(&sent).send().await.unwrap();
            assert_eq!(r.headers()["cache-control"], "no-store");
            assert_eq!(r.text().await.unwrap(), js::json(&sent));
            assert_eq!(client::http().get(at("/panic")).send().await.unwrap().status(), 500);
            let mut r = client::http().get(at("/events")).send().await.unwrap();
            assert_eq!(&r.chunk().await.unwrap().unwrap()[..], b"data: {\"n\":1}\n\n");
            assert!(!left.get());
            drop(r);
            sleep(200).await;
            assert!(left.get());
            let tcp = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            let (mut s, _) = tokio_tungstenite::client_async(format!("ws://127.0.0.1:{port}/ws"), tcp).await.unwrap();
            s.send(ws::Message::text("hello")).await.unwrap();
            assert_eq!(s.next().await.unwrap().unwrap().into_text().unwrap().as_str(), "hello");
            let t = after(1, || {});
            t.stop();
            server.cut();
            sleep(50).await;
            assert_eq!(server.open(), 0);
        });
    }
}
