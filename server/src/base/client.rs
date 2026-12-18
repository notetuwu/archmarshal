// Asking other servers (fetch). One client for the whole program: its connections are kept a short while and used again.
// Dropping an answer ends the request. To stop one: `client::send(request, &signal).await?`.
use super::{Res, Signal};
use std::sync::LazyLock;
use std::time::Duration;

static HTTP: LazyLock<reqwest::Client> = LazyLock::new(|| base().build().expect("an HTTP client"));
/// The usual settings, for a client of a module's own (no redirects, a proxy).
pub fn base() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .user_agent("archmarshal")
        .no_proxy()
        .http1_only()
        .pool_idle_timeout(Duration::from_secs(15))
        .pool_max_idle_per_host(4)
        .redirect(reqwest::redirect::Policy::limited(20))
        // (That nothing listens on this computer is told at once, as it was in Node: knock.rs.)
        .connector_layer(super::knock::Knock)
}
pub fn http() -> &'static reqwest::Client {
    &HTTP
}
/// Sends it, unless `signal` is stopped first.
pub async fn send(r: reqwest::RequestBuilder, signal: &Signal) -> Res<reqwest::Response> {
    Ok(signal.race(r.send()).await??)
}
/// GET as JSON within `ms`; an error when it isn't a 2xx.
pub async fn get_json(url: &str, ms: u64) -> Res<serde_json::Value> {
    let work = async { Res::Ok(http().get(url).send().await?.error_for_status()?.json().await?) };
    tokio::time::timeout(Duration::from_millis(ms), work).await?
}
