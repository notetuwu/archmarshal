// What the portal shares with the apps added to it, and only as far as the person granted it to each (Settings →
// Apps): its AI setup (API keys, Ollama's address, the other local model servers), so the app uses the portal's
// models instead of its own settings; and the Gmail accounts connected here, read with a token handed out for a while.
// (server/share.ts; not the sharing of folders, which is `share`.)
//
// Every request the portal passes on to an app's server (through the proxy, or its own calls) carries the portal's
// address and that app's own token. The app's server then asks the portal with the token. A token is new each time
// the portal starts, belongs to one app, and is only ever sent to that app's server: a web page, another program or
// another app can't use it to read the keys.
use crate::ai::{KNOWN_LOCAL, is_local_url};
use crate::base::*;
use crate::google::{cloud_account, drive_account, gmail_accounts};
use crate::shared::types::*;
use indexmap::IndexMap;
use std::cell::RefCell;

thread_local! {
    static TOKENS: RefCell<IndexMap<String, String>> = RefCell::default();
}
fn token_of(url: &str) -> String {
    TOKENS.with_borrow_mut(|t| t.entry(url.to_string()).or_insert_with(js::uuid).clone())
}

/// The headers a request to an app carries: the portal's address and the app's token.
pub fn headers_for(url: &str) -> Vec<(&'static str, String)> {
    vec![("x-portal-url", format!("http://127.0.0.1:{}", crate::share::api_port())), ("x-portal-token", token_of(url))]
}

/// The app a request's token belongs to (still added and switched on), or None.
pub fn app_of(authorization: &str) -> Option<AppEntry> {
    let token = authorization.strip_prefix("Bearer ").filter(|t| !t.is_empty() && !t.contains(['\n', '\r']))?;
    let url = TOKENS.with_borrow(|t| t.iter().find(|(_, v)| *v == token).map(|(k, _)| k.clone()))?;
    crate::store::read_settings().apps.iter().find(|a| a.url == url && a.enabled).cloned()
}

/// How a thinking level is named to apps (docs/apps.md): the highest is "most".
pub fn app_level(e: StrataEffort) -> &'static str {
    match e {
        StrataEffort::Off => "off",
        StrataEffort::Low => "low",
        StrataEffort::High => "high",
        StrataEffort::Xhigh => "most",
    }
}

/// GET /api/share/ai, for an app's server: what this app was granted, nothing more. Local servers go as [name,
/// address without /v1].
pub fn shared_ai(app: &AppEntry) -> Value {
    let s = crate::store::read_settings();
    let models = app.grants.models;
    let gmail: Vec<Value> = if app.grants.gmail {
        gmail_accounts()
            .into_iter()
            .map(|a| match a.expired.filter(|e| *e) {
                Some(e) => json!({ "email": a.email, "expired": e }),
                None => json!({ "email": a.email }),
            })
            .collect()
    } else {
        vec![]
    };
    let account = |granted: bool, email: String| {
        if granted && !email.is_empty() { json!({ "email": email }) } else { Value::Null }
    };
    let mut local: Vec<[String; 2]> = vec![];
    if models {
        local.push(["Strata".into(), s.ai.strata_url.clone()]);
        // (Only once it's set up: until then the port is whatever else's usual one.)
        let basalt = if s.ai.basalt_dir.is_empty() { "" } else { s.ai.basalt_url.as_str() };
        if !basalt.is_empty() {
            local.push(["Basalt".into(), basalt.to_string()]);
        }
        if s.ai.find_local {
            for (_, name, base) in KNOWN_LOCAL.iter().filter(|(_, _, b)| *b != s.ai.strata_url && *b != basalt) {
                local.push([name.to_string(), base.to_string()]);
            }
        }
        for x in
            s.ai.servers.iter().filter(|x| is_local_url(&x.base_url) && x.api_key.as_deref().is_none_or(str::is_empty))
        {
            local.push([x.name.clone(), x.base_url.strip_suffix("/v1").unwrap_or(&x.base_url).to_string()]);
        }
    }
    let or_none = |v: &str| if models { v.to_string() } else { String::new() };
    json!({
        "name": s.theme.brand,
        "grants": app.grants,
        "gmail": gmail,
        // The Google account whose Drive the app may use (GET /api/share/drive-token hands out the token), if one is
        // connected with it.
        "drive": account(app.grants.drive, drive_account()),
        // The Google account whose Cloud projects the app may read (GET /api/share/cloud-token hands out the token).
        "cloud": account(app.grants.cloud, cloud_account()),
        // The SearXNG set up here (Settings → Web search), for any added app: { url }. POST /api/share/searxng/start
        // starts it.
        "searxng": crate::searxng::shared_searxng().map_or(Value::Null, |url| json!({ "url": url })),
        "keys": if models { json!(s.ai.keys) } else { json!({}) },
        "ollamaUrl": or_none(&s.ai.ollama_url),
        // Strata's address: the model it serves answers there over the OpenAI chat API. It is in localServers too, so
        // an app that only reads that list finds it.
        "strataUrl": or_none(&s.ai.strata_url),
        // How much Strata's model thinks (Settings → Local models): apps ask it for the same.
        "strataThinking": if models { app_level(s.ai.strata_effort) } else { "" },
        "localServers": local,
    })
}
