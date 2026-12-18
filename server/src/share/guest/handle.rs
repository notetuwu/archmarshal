// One guest request, from its first checks to its answer: the page, its assets, and whatever the desk answers.
use super::checks::{cross_site, own_host, own_origin, read_json};
use super::files::{PAGE_CSP, static_file};
use super::link::{Answer, Link};
use super::send::{Ctx, send_file, sent};
use super::upload::upload;
use crate::base::reply::whole;
use crate::base::*;
use crate::share::desk::Ask;
use crate::share::limits::{LIMITS, take};
use crate::shared::drive_share::GUEST_EDIT_ROUTES;

fn json_reply(status: u16, body: &Value, extra: &[(&str, &str)]) -> Reply {
    let mut h = vec![("Content-Type", "application/json")];
    h.extend_from_slice(extra);
    whole(status, &h, js::json(body))
}
/// One guest request. Answers it however it goes.
pub async fn handle_share_request(req: Rc<Req>, link: Rc<Link>, cx: Ctx) -> Reply {
    let p = req.path().to_string();
    let method = req.method().to_string();
    let address = req.target.clone();
    // (Before anything else: not too many from one visitor — unlogged past the limit, or the log would be what fills the
    // disk —, this server's own host, not another site's request.)
    if !take(&format!("req:{}", cx.client), LIMITS.requests.max, LIMITS.requests.ms) {
        return json_reply(429, &json!({ "error": "Too many requests. Wait a minute." }), &[("Retry-After", "60")]);
    }
    let say = |status: u16, body: Value, who: Option<&str>| {
        link.log(who, &method, &address, status);
        sent(status, &body, &[])
    };
    if !own_host(&req) {
        return say(421, json!({ "error": "Not this server's address." }), None);
    }
    if !own_origin(&req, &link.base.borrow()) || cross_site(&req, &p) {
        return say(403, json!({ "error": "Not for you." }), None);
    }
    let who = std::cell::RefCell::new(None::<String>);
    let r = async {
        if (p == "/" || p == "/app" || re!(r"^/inv/[\w-]{1,100}$").is_match(&p)) && method == "GET" {
            let html = link.page().await?;
            let h = [
                ("Content-Type", "text/html; charset=utf-8"),
                ("Cache-Control", "no-store"),
                ("Content-Security-Policy", PAGE_CSP),
            ];
            link.log(None, &method, &address, 200);
            return Ok(whole(200, &h, html));
        }
        if method == "GET" && static_file(&p).is_some() {
            let a = link.asset(&p).await?;
            return Ok(send_file(&req, &link, a, &cx, None).await);
        }
        // (A program's link for apps comes as `Authorization: Bearer <token>`, with no cookies; when there's one, cookies
        // the browser sent along are left out, so the two credentials never mix. A header that isn't a bearer token is a
        // wrong token: it counts as a failed try.)
        let bearer = req.head("authorization").map(|auth| {
            re!(r"^Bearer ([A-Za-z0-9_-]{1,200})$")
                .captures(js::trim(auth))
                .map(|c| c[1].to_string())
                .unwrap_or_default()
        });
        let ask = Ask {
            method: method.clone(),
            address: address.clone(),
            cookie: if bearer.is_none() { js::cut(req.header("cookie"), 8192).to_string() } else { String::new() },
            client: cx.client.clone(),
            bearer: bearer.clone(),
            if_match: req.head("if-match").filter(|_| method == "PUT").map(|m| js::cut(m, 200).to_string()),
            ..Default::default()
        };
        // (Uploads, and a link for apps saving a new version of a file: streamed on, the desk checks and writes them.)
        if (p == "/api/drive/upload" && method == "POST") || (p == "/api/drive/file" && method == "PUT") {
            return Ok(upload(&req, &ask, &link, &cx).await);
        }
        let mut r = link.ask(&ask).await?;
        if matches!(r, Answer::Code) && bearer.is_none() {
            let code = read_json(&req, 4 * 1024).await;
            cx.body_done.set(true);
            let code = js::text(&code?["code"]);
            r = link.ask(&Ask { code: Some(js::cut(&code, 100).to_string()), ..ask.clone() }).await?;
        }
        // (A guest's change: what to change comes as a small JSON body, read only once the desk has said this guest may
        // ask for it at all — signed in, the share theirs, the change granted them; edits.rs checks all of it, on
        // Archmarshal's side. The same for a guest's new link for apps.)
        if let Answer::Body { .. } = r
            && method == "POST"
            && (GUEST_EDIT_ROUTES.contains(&p.as_str()) || (p == "/api/applinks" && bearer.is_none()))
        {
            let max = if p == "/api/applinks" { 4 * 1024 } else { 64 * 1024 };
            let body = read_json(&req, max).await;
            cx.body_done.set(true);
            r = link.ask(&Ask { body: Some(body?), ..ask.clone() }).await?;
        }
        match r {
            Answer::Json { status, body, cookies, who } => {
                let c: Vec<(&str, &str)> = cookies.iter().map(|c| ("Set-Cookie", c.as_str())).collect();
                link.log(who.as_deref(), &method, &address, status);
                Ok(sent(status, &body, &c))
            }
            Answer::Code | Answer::Body { .. } => Ok(say(500, json!({ "error": "Something went wrong." }), None)),
            Answer::Bytes { kind, keep, who: w, bytes } => {
                who.replace(w.clone());
                let cache = format!("private, max-age={keep}");
                let len = bytes.len().to_string();
                let h = [
                    ("Content-Type", kind.as_str()),
                    ("Cache-Control", cache.as_str()),
                    ("Content-Length", len.as_str()),
                ];
                link.log(w.as_deref(), &method, &address, 200);
                Ok(whole(200, &h, if method == "HEAD" { bytes::Bytes::new() } else { bytes }))
            }
            a @ Answer::File { .. } => {
                let w = match &a {
                    Answer::File { who, .. } => who.clone(),
                    _ => None,
                };
                who.replace(w.clone());
                let r = send_file(&req, &link, a, &cx, Some(w.as_deref())).await;
                Ok(r)
            }
        }
    }
    .await;
    r.unwrap_or_else(|e: Fail| {
        // (Only what was written for a guest to read is said: anything else could name this computer's folders.)
        let status = if e.is("PathError") { 400 } else { e.status.unwrap_or(500) };
        if status == 500 {
            eprintln!("[share] {}", e.message);
        }
        let message = if status == 500 { "Something went wrong." } else { e.message.as_str() };
        say(status, json!({ "error": message }), who.borrow().as_deref())
    })
}
