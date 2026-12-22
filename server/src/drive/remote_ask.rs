// Asking the other computer a shared drive is on (remote.rs): what a page asks of such a drive goes on with the link's
// token, and only what a link for apps may do (reading, and uploading where it's allowed). What comes back is somebody
// else's: files are sent on with this server's own headers, never as a page.
use super::remote::{Remote, remote_of};
use super::safe::ext_name;
use crate::base::*;
use futures_util::StreamExt;
use std::sync::LazyLock;
use std::time::Duration;

/// (The token goes to that address only: no redirects.)
static ASK: LazyLock<reqwest::Client> = LazyLock::new(|| {
    let none = reqwest::redirect::Policy::none();
    client::base().redirect(none).connect_timeout(Duration::from_secs(10)).build().expect("an HTTP client")
});
/// A list or a preview is at most this large.
const JSON_MAX: usize = 32 << 20;

fn away(r: &Remote) -> Fail {
    fail!(409; "{} can't be reached right now: the computer it's on may be off or offline.", r.name)
}
fn asked(r: &Remote, method: reqwest::Method, route: &str, query: &[(&str, &str)]) -> Res<reqwest::RequestBuilder> {
    let mut u = url::Url::parse(&format!("{}/api/drive{route}", r.base))?;
    if !r.link.is_empty() {
        u.query_pairs_mut().append_pair("drive", &r.link);
    }
    for (k, v) in query {
        u.query_pairs_mut().append_pair(k, v);
    }
    Ok(ASK.request(method, u).bearer_auth(&r.token))
}
async fn small(res: reqwest::Response) -> Res<Value> {
    let mut all = vec![];
    let mut from = res.bytes_stream();
    while let Some(b) = from.next().await {
        all.extend_from_slice(&b?);
        if all.len() > JSON_MAX {
            bail!("The other computer's answer is too large.");
        }
    }
    Ok(serde_json::from_slice(&all).unwrap_or(Value::Null))
}
/// Its refusal in its own words, with a status Drive passes on.
async fn refusal(r: &Remote, res: reqwest::Response) -> Fail {
    let status = res.status().as_u16();
    if status == 401 && r.link.is_empty() {
        return fail!(403; "That link doesn't work (any more). Ask for a new one.");
    }
    if status == 401 {
        return fail!(403; "The link for {} no longer works. Ask for a new one.", r.name);
    }
    let said = small(res).await.unwrap_or(Value::Null);
    let why = js::cut(said["error"].as_str().unwrap_or(""), 300).to_string();
    let why = if why.is_empty() { format!("{} said {status}.", r.name) } else { why };
    Fail::new(why).status(if [400, 403, 404, 409].contains(&status) { status } else { 409 })
}
async fn send(r: &Remote, q: reqwest::RequestBuilder, ms: u64) -> Res<reqwest::Response> {
    let got = tokio::time::timeout(Duration::from_millis(ms), q.send()).await;
    let res = got.ok().and_then(Result::ok).ok_or_else(|| away(r))?;
    // (A range that isn't there is an answer too.)
    if res.status().is_success() || res.status().as_u16() == 416 { Ok(res) } else { Err(refusal(r, res).await) }
}

/// GET as JSON.
pub async fn ask_json(r: &Remote, route: &str, query: &[(&str, &str)]) -> Res<Value> {
    small(send(r, asked(r, reqwest::Method::GET, route, query)?, 25_000).await?).await
}
/// A file of it, to be read as it comes.
pub async fn ask_file(r: &Remote, path: &str) -> Res<reqwest::Response> {
    send(r, asked(r, reqwest::Method::GET, "/file", &[("path", path)])?, 30_000).await
}

/// A file passed on, with ranges, under this server's own headers.
async fn file(r: &Remote, req: &Rc<Req>, thumb: bool) -> Res<Reply> {
    let path = req.q("path");
    let full = req.q("full");
    let method = if req.method() == "HEAD" { reqwest::Method::HEAD } else { reqwest::Method::GET };
    let q = if thumb {
        asked(r, method, "/thumb", &[("path", &path), ("full", &full)])?
    } else {
        let q = asked(r, method, "/file", &[("path", &path)])?;
        if req.header("range").is_empty() { q } else { q.header("range", req.header("range")) }
    };
    let res = send(r, q, 60_000).await?;
    let ext = if thumb { ".jpg".into() } else { ext_name(&path).to_lowercase() };
    let mut h = super::routes::file_headers(&ext, req.query("download"));
    if thumb {
        h.retain(|(k, _)| *k != "Cache-Control");
        h.push(("Cache-Control", "private, max-age=3600".into()));
    } else {
        h.push(("Accept-Ranges", "bytes".into()));
    }
    if let Some(v) = res.headers().get("content-range").and_then(|v| v.to_str().ok()) {
        h.push(("Content-Range", v.into()));
    }
    let length = res.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok());
    let status = res.status().as_u16();
    let h: Vec<(&str, &str)> = h.iter().map(|(k, v)| (*k, v.as_str())).collect();
    if req.method() == "HEAD" {
        let mut out = reply::whole(status, &h, "");
        if let Some(n) = length {
            reply::set(&mut out, "Content-Length", &u64::to_string(&n));
        }
        return Ok(out);
    }
    let body = res.bytes_stream().map(|b| b.map_err(Into::into));
    Ok(reply::pipe(status, &h, length, body))
}

async fn upload(r: &Remote, req: &Rc<Req>) -> Res<Value> {
    let (dir, name) = (req.q("dir"), req.q("name"));
    let mut q = asked(r, reqwest::Method::POST, "/upload", &[("dir", &dir), ("name", &name)])?;
    if !req.header("content-length").is_empty() {
        q = q.header("content-length", req.header("content-length"));
    }
    // (The request's body lives on this thread, the client wants one that may move: handed over piece by piece.)
    let (tx, rx) = tokio::sync::mpsc::channel::<std::io::Result<bytes::Bytes>>(4);
    let mut body = req.stream();
    go(async move {
        while let Some(b) = body.next().await {
            if tx.send(b.map_err(|e| std::io::Error::other(e.message))).await.is_err() {
                return;
            }
        }
    });
    let q = q.body(reqwest::Body::wrap_stream(tokio_stream::wrappers::ReceiverStream::new(rx)));
    small(send(r, q, 6 * 3_600_000).await?).await
}

/// What a page asks of a shared drive. None: the drive it names isn't one, or it's one of the drives' own routes.
pub async fn remote_routes(req: &Rc<Req>, route: &str) -> Res<Option<Reply>> {
    let own = ["/state", "/available", "/unpin"].contains(&route) || route.starts_with("/drives");
    let Some(r) = remote_of(&req.q("drive")).filter(|_| !own) else { return Ok(None) };
    let get = |k: &str| req.q(k);
    let v = match (req.method(), route) {
        ("GET", "/list") => ask_json(&r, route, &[("dir", &get("dir")), ("q", &get("q"))]).await?,
        ("GET", "/children") => ask_json(&r, route, &[("dir", &get("dir"))]).await?,
        ("GET", "/preview" | "/meta") => ask_json(&r, route, &[("path", &get("path"))]).await?,
        ("GET" | "HEAD", "/file") => return file(&r, req, false).await.map(Some),
        ("GET", "/thumb") => return file(&r, req, true).await.map(Some),
        ("POST", "/upload") => upload(&r, req).await?,
        // (What a drive of one's own has besides: nothing of it is known here.)
        ("GET", "/folder-colours") => json!({ "colours": {} }),
        ("GET", "/notes") => json!({ "text": "", "updated": 0 }),
        ("GET", "/activity") => json!({ "events": [], "lastOpened": 0 }),
        _ => {
            return Err(
                fail!(403; "{} is shared with you to read{}.", r.name, " and, where it's allowed, to upload to"),
            );
        }
    };
    Ok(Some(reply::json(200, &v)))
}
