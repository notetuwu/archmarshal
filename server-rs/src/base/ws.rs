// The server's side of a WebSocket.
use super::reply::{Reply, whole};
use super::{Req, go};
use hyper_util::rt::TokioIo;
use std::future::Future;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::{handshake::derive_accept_key, protocol::Role};
pub use tokio_tungstenite::tungstenite::{Message, Utf8Bytes};

pub type Socket = WebSocketStream<TokioIo<hyper::upgrade::Upgraded>>;

/// The request asks for a WebSocket.
pub fn wanted(req: &Req) -> bool {
    req.header("upgrade").eq_ignore_ascii_case("websocket") && req.head("sec-websocket-key").is_some()
}
/// Answers the request with a WebSocket, which is given to `serve` once it's open.
pub fn open<F: Future<Output = ()> + 'static>(req: &Req, serve: impl FnOnce(Socket) -> F + 'static) -> Reply {
    let up = req.upgrade.borrow_mut().take();
    let (Some(up), true) = (up, wanted(req)) else {
        return whole(400, &[("connection", "close")], "A WebSocket was expected.");
    };
    let key = derive_accept_key(req.header("sec-websocket-key").as_bytes());
    go(async move {
        if let Ok(io) = up.await {
            serve(WebSocketStream::from_raw_socket(TokioIo::new(io), Role::Server, None).await).await;
        }
    });
    whole(101, &[("connection", "Upgrade"), ("upgrade", "websocket"), ("sec-websocket-accept", &key)], "")
}
