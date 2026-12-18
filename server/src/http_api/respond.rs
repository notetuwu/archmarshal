// What every route of the API shares: answering with JSON, and who may ask at all.
use crate::base::{Handled, Req, reply};
use crate::remote::{device_of, is_local_host};
use serde::Serialize;

/// Answers with JSON (for the route groups: `return json(200, &view)`).
pub fn json(status: u16, body: &impl Serialize) -> Handled {
    reply::reply(status, body)
}
/// An error's answer: `{ error }`.
pub fn error(status: u16, message: &str) -> Handled {
    json(status, &serde_json::json!({ "error": message }))
}

/// The API can spend money (API keys) and reads private chats: it only answers this computer's own pages.
pub fn refused(req: &Req) -> bool {
    // (Another address: a paired phone, through Tailscale, while phone access is on (remote). Nothing else.)
    if !is_local_host(req) {
        return device_of(req).is_none();
    }
    let origin = req.header("origin");
    // (A previewed page is sandboxed, so what it loads itself (module scripts, fetch, fonts) comes with the origin
    // "null": that may read the files of the previewed folder, and nothing else.)
    if origin == "null" && req.method() == "GET" && req.target.starts_with("/api/code/site/") {
        return false;
    }
    !origin.is_empty() && !crate::remote::local_host(&re!(r"^https?://").replace(origin, ""))
}
/// A request the person's own page made: the browser says where it comes from by itself; a model's command or an
/// app's server calling the API doesn't (what only the person may set, a project's test command, needs this).
pub fn from_page(req: &Req) -> bool {
    !req.header("origin").is_empty() && !refused(req) && req.head("sec-fetch-site") == Some("same-origin")
}
