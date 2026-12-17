// Searching the web through the SearXNG set up here (Settings → Web search), started if need be.
use super::{Hit, site_of};
use crate::base::{Res, Signal, Value, client, js};
use crate::searxng::{ensure_searxng, searxng_installed, searxng_url};
use std::cell::Cell;

thread_local! {
    /// When SearXNG last answered (it's asked whether it's up at most once a minute).
    static ANSWERED_AT: Cell<i64> = const { Cell::new(0) };
}

/// Why there's no searching right now, in words for the person.
fn no_search() -> &'static str {
    if searxng_installed() {
        "Web search couldn't be started (Docker has to be able to run). Settings → Web search shows where it stands."
    } else {
        "Web search isn't set up yet. Settings → Web search sets it up."
    }
}

/// Has SearXNG answering (started if need be); asked again at most once a minute.
async fn ready() -> Res {
    if js::now() - ANSWERED_AT.get() < 60_000 {
        return Ok(());
    }
    if !ensure_searxng().await {
        return Err(crate::fail!("{}", no_search()));
    }
    ANSWERED_AT.set(js::now());
    Ok(())
}

/// Searches the web: the best results first. `news`: only news articles (newest reporting on an event).
pub async fn search_web(query: &str, signal: &Signal, max: Option<usize>, news: bool) -> Res<Vec<Hit>> {
    ready().await?;
    let mut u = url::Url::parse(&format!("{}/search", searxng_url()))?;
    u.query_pairs_mut().append_pair("q", query).append_pair("format", "json");
    if news {
        u.query_pairs_mut().append_pair("categories", "news");
    }
    let stop = signal.within(25_000);
    let got: Res<Value> = async {
        let res = client::send(client::http().get(u), &stop).await?;
        if !res.status().is_success() {
            crate::bail!("The search engine said {}.", res.status().as_u16());
        }
        Ok(stop.race(res.json::<Value>()).await??)
    }
    .await;
    let d = match got {
        Ok(d) => d,
        Err(e) => {
            if signal.aborted() {
                return Err(signal.reason());
            }
            ANSWERED_AT.set(0);
            return Err(if re!(r"said \d+").is_match(&e.message) {
                e
            } else {
                crate::fail!("The search engine didn't answer. Try again in a moment.")
            });
        }
    };
    let (mut seen, mut out) = (std::collections::HashSet::new(), Vec::new());
    for r in d.get("results").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default() {
        let url = r.get("url").and_then(Value::as_str).unwrap_or("");
        if !re!(r"(?i)^https?://").is_match(url) || seen.contains(url) {
            continue;
        }
        seen.insert(url.to_string());
        let date = match r.get("publishedDate") {
            Some(Value::String(d)) if re!(r"^\d{4}-\d{2}-\d{2}").is_match(d) => Some(js::cut(d, 10).to_string()),
            _ => None,
        };
        let title = r.get("title").filter(|t| js::truthy(t)).map_or_else(|| url.to_string(), js::text);
        let snippet = r.get("content").filter(|t| js::truthy(t)).map(js::text).unwrap_or_default();
        out.push(Hit {
            url: url.to_string(),
            title: js::cut(&js::one_line(&title), 200).to_string(),
            snippet: js::cut(&js::one_line(&snippet), 400).to_string(),
            site: site_of(url),
            date,
        });
        if out.len() >= max.filter(|m| *m > 0).unwrap_or(8) {
            break;
        }
    }
    Ok(out)
}
