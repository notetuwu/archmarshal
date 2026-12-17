// Open VSX (open-vsx.org): fetching from it, only from its own addresses and never more than a limit, and searching
// its Snippets category.
use super::common::{bad, is_id, mb, number};
use super::state::read_state;
use crate::base::*;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

pub const REGISTRY: &str = "https://open-vsx.org";
pub const MAX_VSIX: u64 = 25 * 1024 * 1024;
pub const MAX_ENTRY: u64 = 8 * 1024 * 1024;
pub const MAX_SNIPPET_BYTES: u64 = 16 * 1024 * 1024;
pub const MAX_PACK_FILES: usize = 60;
pub const MAX_PACK_SNIPPETS: usize = 10000;
fn allowed(host: &str) -> bool {
    host == "open-vsx.org" || host.ends_with(".open-vsx.org") || host == "openvsx.eclipsecontent.org"
}
const UNREACHABLE: &str =
    "Open VSX (open-vsx.org) can't be reached. Check the internet connection, or try again in a while.";

/// Redirects are followed here, one by one, so each address is checked.
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    client::base()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Archmarshal (code editor snippets)")
        .build()
        .expect("an HTTP client")
});

/// Something from Open VSX, at most `max` bytes. Redirects are followed only to Open VSX's own addresses.
pub async fn fetch_from(url: &str, max: u64, what: &str) -> Res<Vec<u8>> {
    let mut url = url::Url::parse(url).map_err(|_| Fail::new("Invalid URL"))?;
    let until = Instant::now() + Duration::from_millis(if what == "search" { 15_000 } else { 60_000 });
    for _ in 0..5 {
        let host = url.host_str().unwrap_or("").to_string();
        if url.scheme() != "https" || !allowed(&host) {
            return Err(bad(
                502,
                format!(
                    "Open VSX sent the {what} on to {host}, which isn't one of its own addresses, so it wasn't fetched."
                ),
            ));
        }
        let left = until.saturating_duration_since(Instant::now());
        let mut res = match tokio::time::timeout(left, CLIENT.get(url.clone()).send()).await {
            Err(_) => return Err(bad(502, "Open VSX (open-vsx.org) took too long to answer. Try again in a while.")),
            Ok(Err(_)) => return Err(bad(502, UNREACHABLE)),
            Ok(Ok(r)) => r,
        };
        let status = res.status().as_u16();
        let to = res.headers().get("location").and_then(|v| v.to_str().ok()).filter(|v| !v.is_empty());
        if (300..400).contains(&status)
            && let Some(to) = to
        {
            url = url.join(to).map_err(|_| Fail::new("Invalid URL"))?;
            continue;
        }
        if status == 404 {
            return Err(bad(404, "Open VSX doesn't have that extension (anymore)."));
        }
        if status == 429 {
            return Err(bad(503, "Open VSX asks to wait a little (too many requests at once). Try again in a minute."));
        }
        if !res.status().is_success() {
            return Err(bad(502, format!("Open VSX answered with an error ({status}). Try again in a while.")));
        }
        let len = res.headers().get("content-length").and_then(|v| v.to_str().ok()?.trim().parse::<u64>().ok());
        if let Some(len) = len.filter(|l| *l > max) {
            return Err(bad(413, format!("The {what} is {}: more than the {} it may be.", mb(len), mb(max))));
        }
        let mut out = Vec::new();
        loop {
            let left = until.saturating_duration_since(Instant::now());
            match tokio::time::timeout(left, res.chunk()).await {
                Ok(Ok(Some(c))) => {
                    if (out.len() + c.len()) as u64 > max {
                        return Err(bad(413, format!("The {what} is more than the {} it may be.", mb(max))));
                    }
                    out.extend_from_slice(&c);
                }
                Ok(Ok(None)) => return Ok(out),
                _ => return Err(bad(502, format!("The {what} from Open VSX broke off. Try again."))),
            }
        }
    }
    Err(bad(502, "Open VSX sent it on too many times. Try again in a while."))
}
pub async fn fetch_json(url: &str, what: &str) -> Res<Value> {
    let buf = fetch_from(url, 4 * 1024 * 1024, what).await?;
    serde_json::from_slice(&buf).map_err(|_| {
        bad(502, "Open VSX answered with something that isn't what it usually sends. Try again in a while.")
    })
}

/// Number(v) || 0
pub fn count(v: &Value) -> Value {
    let n = js::number(v);
    number(if n.is_nan() { 0.0 } else { n })
}
/// String(a || b)
pub fn either(a: &Value, b: &Value) -> String {
    js::text(if js::truthy(a) { a } else { b })
}

pub async fn search(q: &str, offset: f64) -> Res<Value> {
    let offset = js::num(offset.min(2000.0).max(0.0));
    let params = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("category", "Snippets")
        .append_pair("query", js::cut(q, 200))
        .append_pair("size", "20")
        .append_pair("offset", &offset)
        .finish();
    let r = fetch_json(&format!("{REGISTRY}/api/-/search?{params}"), "search").await?;
    let have: Vec<String> = read_state().packs.iter().map(|p| js::text(&p["id"])).collect();
    let mut results = vec![];
    for e in r["extensions"].as_array().map(Vec::as_slice).unwrap_or_default() {
        let (Some(ns), Some(name)) = (e["namespace"].as_str(), e["name"].as_str()) else { continue };
        let id = format!("{ns}.{name}");
        if !is_id(&id) {
            continue;
        }
        let rating = if e["averageRating"].is_number() { e["averageRating"].clone() } else { Value::Null };
        results.push(json!({
            "id": id,
            "title": either(&e["displayName"], &e["name"]),
            "publisher": ns,
            "description": either(&e["description"], &json!("")),
            "version": either(&e["version"], &json!("")),
            "downloads": count(&e["downloadCount"]),
            "rating": rating,
            "reviews": count(&e["reviewCount"]),
            "verified": js::truthy(&e["verified"]),
            "deprecated": js::truthy(&e["deprecated"]),
            "installed": have.contains(&id),
        }));
    }
    let total = js::number(&r["totalSize"]);
    let total = if total.is_nan() || total == 0.0 { number(results.len() as f64) } else { number(total) };
    Ok(json!({ "total": total, "results": results }))
}
