// What the front answers with: JSON, and files the desk opened for it (whole, or the part a Range header asks for: a
// video that seeks), their bytes coming over the pipes as the visitor takes them.
use super::link::{Answer, Link};
use crate::base::reply::{pipe, whole};
use crate::base::*;
use crate::share::wire::{Chan, Mux};
use bytes::Bytes;
use std::cell::Cell;

/// What one request's handling may need of its connection: who the visitor is, whether its body may take its time (an
/// upload), whether its body has all been read, and the connection's end.
#[derive(Clone)]
pub struct Ctx {
    pub client: String,
    pub dawdle: Rc<Cell<bool>>,
    pub body_done: Rc<Cell<bool>>,
    pub cut: Signal,
}

/// A JSON answer, never kept by the browser, with its cookies.
pub fn sent(status: u16, body: &Value, cookies: &[(&str, &str)]) -> Reply {
    let mut r = whole(status, &[("Content-Type", "application/json"), ("Cache-Control", "no-store")], js::json(body));
    for (_, v) in cookies {
        if let Ok(v) = http::HeaderValue::from_str(v) {
            r.headers_mut().append(http::header::SET_COOKIE, v);
        }
    }
    r
}

/// Ends a file's channel when its answer is dropped before it's through (the visitor left).
struct Reading {
    chan: Rc<Chan>,
    mux: Rc<Mux>,
    left: u64,
}
impl Drop for Reading {
    fn drop(&mut self) {
        if self.left > 0 {
            self.chan.cut(&self.mux);
        }
    }
}

/// The desk's answer for a file (`a`), as the answer to `req`; `log`: Some(who) to write it down (not the page's
/// files). A refusal of the desk's is answered as it is.
pub async fn send_file(req: &Req, link: &Rc<Link>, a: Answer, _cx: &Ctx, log: Option<Option<&str>>) -> Reply {
    let (method, address) = (req.method(), req.target.as_str());
    let (file, size, headers, ranges) = match a {
        Answer::File { file, size, headers, ranges, .. } => (file, size, headers, ranges),
        Answer::Json { status, body, cookies, who } => {
            link.log(who.as_deref(), method, address, status);
            let c: Vec<(&str, &str)> = cookies.iter().map(|c| ("Set-Cookie", c.as_str())).collect();
            return sent(status, &body, &c);
        }
        _ => return sent(500, &json!({ "error": "Something went wrong." }), &[]),
    };
    let note = |status: u16| {
        if let Some(who) = log {
            link.log(who, method, address, status);
        }
    };
    let size_f = size as f64;
    let (mut start, mut end, mut status) = (0f64, size_f - 1.0, 200u16);
    let m = if ranges { re!(r"^bytes=(\d*)-(\d*)$").captures(req.header("range")) } else { None };
    if let Some(m) = m.filter(|m| !m[1].is_empty() || !m[2].is_empty()) {
        let num = |s: &str| s.parse::<f64>().unwrap_or(f64::INFINITY);
        start = if !m[1].is_empty() { num(&m[1]) } else { (size_f - num(&m[2])).max(0.0) };
        if !m[1].is_empty() && !m[2].is_empty() {
            end = num(&m[2]).min(size_f - 1.0);
        }
        if start > end {
            link.close(file);
            note(416);
            return whole(416, &[("Content-Range", &format!("bytes */{size}"))], Bytes::new());
        }
        status = 206;
    }
    let length = (end - start + 1.0).max(0.0) as u64;
    let mut h: Vec<(String, String)> = headers;
    if ranges {
        h.push(("Accept-Ranges".into(), "bytes".into()));
    }
    if status == 206 {
        h.push(("Content-Range".into(), format!("bytes {}-{}/{size}", start as u64, end as u64)));
    }
    h.push(("Content-Length".into(), length.to_string()));
    let h: Vec<(&str, &str)> = h.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    if method == "HEAD" || end < start {
        link.close(file);
        note(status);
        return whole(status, &h, Bytes::new());
    }
    let chan = match link.read(file, start as u64, end as u64).await {
        Ok(c) => c,
        Err(e) => {
            let s = e.status.unwrap_or(500);
            link.log(log.flatten(), method, address, s);
            return sent(
                s,
                &json!({ "error": if s == 500 { "Something went wrong." } else { e.message.as_str() } }),
                &[],
            );
        }
    };
    note(status);
    let reading = Reading { chan, mux: link.mux.clone(), left: length };
    let body = futures_util::stream::unfold(reading, |mut r| async move {
        if r.left == 0 {
            return None;
        }
        match r.chan.recv(&r.mux).await {
            Some(b) => {
                r.left = r.left.saturating_sub(b.len() as u64);
                Some((Ok(b), r))
            }
            // (Cut half-way: so is the answer.)
            None => Some((Err(fail!("The file stopped half-way.")), r)),
        }
    });
    pipe(status, &h, Some(length), body)
}
