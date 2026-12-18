// The web, for the chat: searching through the SearXNG set up here (Settings → Web search), and reading a page as
// plain text. Used by the chat's web tools (apps/web) and by deep research (research/). Pages are fetched by this
// computer, so only public addresses are opened: a page (or a model misled by one) can't make the portal read
// something on this computer or the home network.
// Parts: search.rs (searching), read.rs (opening a page), extract.rs (HTML to text).
mod extract;
mod read;
mod search;

pub use extract::extract;
pub use read::read_page;
pub use search::search_web;
use serde::Serialize;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Hit {
    pub url: String,
    pub title: String,
    pub snippet: String,
    pub site: String,
    /// YYYY-MM-DD, when the search engine knows it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Page {
    pub url: String,
    pub title: String,
    pub site: String,
    pub date: Option<String>,
    pub text: String,
}

/// The site of an address, without "www.": "" when it isn't one.
pub fn site_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.strip_prefix("www.").unwrap_or(h).to_string()))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests;
