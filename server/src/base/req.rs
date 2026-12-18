// A request, as the handlers read it.
use super::{Res, Signal, js};
use bytes::{Bytes, BytesMut};
use futures_util::{Stream, StreamExt, stream};
use http_body_util::BodyExt;
use hyper::body::Incoming;
use serde_json::Value;
use std::cell::RefCell;
use std::net::SocketAddr;
use url::Url;

pub struct Req {
    method: String,
    /// The path and query as they came.
    pub target: String,
    pub url: Url,
    pub headers: http::HeaderMap,
    pub peer: Option<SocketAddr>,
    body: RefCell<Option<Incoming>>,
    read: RefCell<Option<Value>>,
    pub(super) upgrade: RefCell<Option<hyper::upgrade::OnUpgrade>>,
    /// Stopped once the answer is through, or whoever asked has gone (`res.on("close")`).
    pub gone: Signal,
}
impl Req {
    /// None: the address can't be read.
    pub fn new(mut from: http::Request<Incoming>, peer: Option<SocketAddr>) -> Option<Req> {
        let upgrade = hyper::upgrade::on(&mut from);
        let (parts, body) = from.into_parts();
        let target = parts.uri.path_and_query().map_or_else(|| "/".to_string(), |p| p.to_string());
        // (As `new URL(req.url, "http://localhost")` does, "//" is another host's address: not one of ours.)
        if target.starts_with("//") || !target.starts_with('/') {
            return None;
        }
        let url = Url::parse(&format!("http://localhost{target}")).ok()?;
        Some(Req {
            method: parts.method.as_str().to_string(),
            target,
            url,
            headers: parts.headers,
            peer,
            body: RefCell::new(Some(body)),
            read: RefCell::default(),
            upgrade: RefCell::new(Some(upgrade)),
            gone: Signal::new(),
        })
    }
    /// A request of the server's own to itself, without a network in between: GET, with these headers.
    pub fn within(target: &str, headers: http::HeaderMap, peer: Option<SocketAddr>) -> Option<Req> {
        if target.starts_with("//") || !target.starts_with('/') {
            return None;
        }
        Some(Req {
            method: "GET".into(),
            target: target.into(),
            url: Url::parse(&format!("http://localhost{target}")).ok()?,
            headers,
            peer,
            body: RefCell::default(),
            read: RefCell::default(),
            upgrade: RefCell::default(),
            gone: Signal::new(),
        })
    }
    /// "GET", "POST"…
    pub fn method(&self) -> &str {
        &self.method
    }
    /// The path, still percent-encoded.
    pub fn path(&self) -> &str {
        self.url.path()
    }
    /// url.searchParams.get(name)
    pub fn query(&self, name: &str) -> Option<String> {
        self.url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned())
    }
    /// url.searchParams.get(name) || ""
    pub fn q(&self, name: &str) -> String {
        self.query(name).unwrap_or_default()
    }
    /// req.headers[name]: None when it isn't there.
    pub fn head(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(|v| v.to_str().unwrap_or(""))
    }
    /// The same, "" when it isn't there.
    pub fn header(&self, name: &str) -> &str {
        self.head(name).unwrap_or("")
    }
    /// The body as JSON, {} when it isn't any; read once, then kept. Too large a one is an error.
    pub async fn json(&self) -> Res<Value> {
        if let Some(v) = &*self.read.borrow() {
            return Ok(v.clone());
        }
        let bytes = self.bytes(40_000_000).await?;
        let v: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| Value::Object(Default::default()));
        *self.read.borrow_mut() = Some(v.clone());
        Ok(v)
    }
    /// The whole body, at most `most` bytes.
    pub async fn bytes(&self, most: usize) -> Res<Bytes> {
        let mut all = BytesMut::new();
        let mut s = self.stream();
        while let Some(b) = s.next().await {
            let b = b?;
            if all.len() + b.len() > most {
                return Err(super::Fail::new("Too large"));
            }
            all.extend_from_slice(&b);
        }
        Ok(all.freeze())
    }
    /// The body as it comes (once; afterwards it's empty).
    pub fn stream(&self) -> impl Stream<Item = Res<Bytes>> + Unpin + use<> {
        let body = self.body.borrow_mut().take();
        Box::pin(stream::unfold(body, |body| async move {
            let mut b = body?;
            loop {
                match b.frame().await? {
                    Ok(f) => {
                        if let Ok(data) = f.into_data() {
                            return Some((Ok(data), Some(b)));
                        }
                    }
                    Err(e) => return Some((Err(e.into()), None)),
                }
            }
        }))
    }
    /// The parts of the path between its slashes, decoded.
    pub fn parts(&self) -> Vec<String> {
        self.path().split('/').filter(|s| !s.is_empty()).map(|s| js::decode(s).unwrap_or_else(|| s.into())).collect()
    }
}
