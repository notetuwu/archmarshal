// Answers: whole ones (`json`), ones written bit by bit (`stream`, for events and lines), ones made of a stream (`pipe`).
use super::{Res, js};
use bytes::Bytes;
use futures_util::Stream;
use http::{HeaderName, HeaderValue};
use hyper::body::{Frame, SizeHint};
use serde::Serialize;
use std::cell::Cell;
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll};
use tokio::sync::{Notify, mpsc};

pub type Reply = http::Response<Body>;
/// What a group of routes answers: None lets the next one look at the request.
pub type Handled = Res<Option<Reply>>;

pub enum Body {
    Full(Option<Bytes>),
    Out(mpsc::UnboundedReceiver<Bytes>, Rc<Waiting>),
    Pipe(Pin<Box<dyn Stream<Item = Res<Bytes>>>>, Option<u64>),
}
/// How much an answer written bit by bit still has to send.
#[derive(Default)]
pub struct Waiting {
    bytes: Cell<usize>,
    less: Notify,
}

/// Answers with JSON.
pub fn json(status: u16, body: &impl Serialize) -> Reply {
    whole(status, &[("content-type", "application/json"), ("cache-control", "no-store")], js::json(body))
}
/// The same for a group of routes: `return reply(200, &view)`.
pub fn reply(status: u16, body: &impl Serialize) -> Handled {
    Ok(Some(json(status, body)))
}
pub fn whole(status: u16, headers: &[(&str, &str)], body: impl Into<Bytes>) -> Reply {
    with(status, headers, Body::Full(Some(body.into())))
}
/// An answer made of a stream, which is only asked for more once what it gave is sent. `length`: when it's known.
pub fn pipe(
    status: u16,
    headers: &[(&str, &str)],
    length: Option<u64>,
    from: impl Stream<Item = Res<Bytes>> + 'static,
) -> Reply {
    with(status, headers, Body::Pipe(Box::pin(from), length))
}
/// An answer that's written to as things happen. It ends when every clone of its Out is dropped.
pub fn stream(status: u16, headers: &[(&str, &str)]) -> (Out, Reply) {
    let ((tx, rx), waiting) = (mpsc::unbounded_channel(), Rc::new(Waiting::default()));
    (Out { tx, waiting: waiting.clone() }, with(status, headers, Body::Out(rx, waiting)))
}
/// Server-sent events.
pub fn events() -> (Out, Reply) {
    stream(200, &[("content-type", "text/event-stream"), ("cache-control", "no-cache")])
}
/// One JSON value a line.
pub fn ndjson() -> (Out, Reply) {
    stream(
        200,
        &[
            ("content-type", "application/x-ndjson; charset=utf-8"),
            ("cache-control", "no-cache"),
            ("x-accel-buffering", "no"),
        ],
    )
}
fn with(status: u16, headers: &[(&str, &str)], body: Body) -> Reply {
    let mut r = http::Response::new(body);
    *r.status_mut() = http::StatusCode::from_u16(status).unwrap_or(http::StatusCode::INTERNAL_SERVER_ERROR);
    for (k, v) in headers {
        set(&mut r, k, v);
    }
    r
}
/// Sets a header (one whose value can't be sent is left out).
pub fn set(r: &mut Reply, name: &str, value: &str) {
    if let (Ok(k), Ok(v)) = (HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_bytes(value.as_bytes())) {
        r.headers_mut().insert(k, v);
    }
}

#[derive(Clone)]
pub struct Out {
    tx: mpsc::UnboundedSender<Bytes>,
    waiting: Rc<Waiting>,
}
impl Out {
    /// False: whoever asked has gone.
    pub fn write(&self, text: impl Into<Bytes>) -> bool {
        let b = text.into();
        let n = b.len();
        let ok = self.tx.send(b).is_ok();
        if ok {
            self.waiting.bytes.set(self.waiting.bytes.get() + n);
        }
        ok
    }
    /// `data: …` and a blank line.
    pub fn event(&self, v: &impl Serialize) -> bool {
        self.write(format!("data: {}\n\n", js::json(v)))
    }
    /// The value on a line of its own.
    pub fn line(&self, v: &impl Serialize) -> bool {
        self.write(format!("{}\n", js::json(v)))
    }
    pub fn gone(&self) -> bool {
        self.tx.is_closed()
    }
    /// Until whoever asked has gone.
    pub async fn closed(&self) {
        self.tx.closed().await;
    }
    /// Until no more than `most` bytes wait to be sent (false: they've gone). For whoever writes a lot.
    pub async fn drained(&self, most: usize) -> bool {
        while self.waiting.bytes.get() > most {
            tokio::select! {
                () = self.waiting.less.notified() => {}
                () = self.tx.closed() => return false,
            }
        }
        !self.gone()
    }
    /// The same answer (to keep a set of them).
    pub fn same(&self, other: &Out) -> bool {
        self.tx.same_channel(&other.tx)
    }
}

impl hyper::body::Body for Body {
    type Data = Bytes;
    type Error = std::io::Error;
    fn poll_frame(self: Pin<&mut Self>, cx: &mut Context) -> Poll<Option<Result<Frame<Bytes>, std::io::Error>>> {
        match self.get_mut() {
            Body::Full(b) => Poll::Ready(b.take().filter(|b| !b.is_empty()).map(|b| Ok(Frame::data(b)))),
            Body::Out(rx, w) => rx.poll_recv(cx).map(|b| {
                b.map(|b| {
                    w.bytes.set(w.bytes.get().saturating_sub(b.len()));
                    w.less.notify_waiters();
                    Ok(Frame::data(b))
                })
            }),
            Body::Pipe(s, _) => s
                .as_mut()
                .poll_next(cx)
                .map(|b| b.map(|b| b.map(Frame::data).map_err(|e| std::io::Error::other(e.message)))),
        }
    }
    fn is_end_stream(&self) -> bool {
        matches!(self, Body::Full(None))
    }
    fn size_hint(&self) -> SizeHint {
        match self {
            Body::Full(b) => SizeHint::with_exact(b.as_ref().map_or(0, |b| b.len() as u64)),
            Body::Pipe(_, Some(n)) => SizeHint::with_exact(*n),
            _ => SizeHint::default(),
        }
    }
}
