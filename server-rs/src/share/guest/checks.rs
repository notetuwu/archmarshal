// The checks every guest request goes through first (its host, its Origin, where the browser says it comes from),
// and a small JSON body read with a limit.
use crate::base::*;
use crate::share::desk::no;

/// Only this server's own address may ask: an Origin from anywhere else is refused, whatever cookie it carries (the
/// same rule the paired phones go by, remote/). The address it answers at is the host the request came to, or the
/// public one it's published at (once it's behind a proxy over the internet).
pub fn own_origin(req: &Req, base: &str) -> bool {
    let Some(origin) = req.head("origin") else { return true }; // no Origin: a link opened in a browser, or a client.
    if origin == "null" {
        return false; // a sandboxed frame: not ours.
    }
    let host = |o: &str| {
        let o = o.strip_prefix("https://").or_else(|| o.strip_prefix("http://")).unwrap_or(o);
        o.split('/').next().unwrap_or("").to_string()
    };
    let mut hosts = vec![req.header("host").to_string()];
    if !base.is_empty() {
        hosts.push(host(base));
    }
    hosts.iter().any(|h| !h.is_empty() && host(origin) == *h)
}

/// The host a request names must be this server's own: this computer's (127.0.0.1, localhost) or a Tailscale name
/// (*.ts.net, where Funnel publishes it). Anything else is a page elsewhere pointing its own name at this computer (DNS
/// rebinding), refused before anything is read.
pub fn own_host(req: &Req) -> bool {
    let host = req.header("host").to_lowercase();
    let host = re!(r":\d+$").replace(&host, "");
    host == "127.0.0.1"
        || host == "localhost"
        || host == "[::1]"
        || re!(r"^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$").is_match(&host)
}
/// A request a browser marks as coming from another site is refused (the session cookie is SameSite=Strict as well;
/// this holds for the routes that need none) — all but a link to the page or an invite being opened as a page of its
/// own: that's someone clicking it in their webmail.
pub fn cross_site(req: &Req, p: &str) -> bool {
    if req.header("sec-fetch-site") != "cross-site" {
        return false;
    }
    let opened = req.method() == "GET"
        && req.header("sec-fetch-mode") == "navigate"
        && req.header("sec-fetch-dest") == "document";
    !(opened && (p == "/" || p == "/app" || p.starts_with("/inv/")))
}

/// The body as JSON ({} when it isn't any), at most `max` bytes.
pub async fn read_json(req: &Req, max: usize) -> Res<Value> {
    let b = req
        .bytes(max)
        .await
        .map_err(|e| if e.message == "Too large" { no(400, "That's too much to ask with.") } else { e })?;
    Ok(serde_json::from_slice(&b).unwrap_or_else(|_| json!({})))
}
/// What's left of the body read and dropped, for at most a second: whether it all came (listen.rs, a request answered
/// before its body was all here).
pub async fn read_rest(req: &Req) -> bool {
    let mut rest = req.stream();
    let all = async {
        loop {
            match futures_util::StreamExt::next(&mut rest).await {
                Some(Ok(_)) => {}
                Some(Err(_)) => break false,
                None => break true,
            }
        }
    };
    matches!(tokio::time::timeout(std::time::Duration::from_secs(1), all).await, Ok(true))
}
