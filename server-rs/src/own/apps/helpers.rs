// The app tools' shared helpers: reading what a model said, an app's address, and which app a model means.
use crate::apps::{LiveApp, live_apps};
use crate::base::*;
use crate::own::tools::refused;
use crate::refuse;
use crate::shared::types::{AppEntry, AppStart, Grants};
use crate::store::read_settings;

pub use crate::own::project_pick::text;
pub use crate::own::tools::str;

/// `text(v, 200)` of an argument.
pub fn arg(a: &crate::own::tools::Args, k: &str) -> String {
    text(a.get(k), 200)
}
/// An address on this computer.
pub fn local(url: &str) -> bool {
    re!(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$").is_match(url)
}
/// The port of an address (its scheme's when it says none; 0 when it isn't one).
pub fn port_of(url: &str) -> u16 {
    match url::Url::parse(url) {
        Ok(u) => u.port().unwrap_or(if u.scheme() == "https" { 443 } else { 80 }),
        Err(_) => 0,
    }
}
pub const WANTS: &[(&str, &str)] = &[
    ("models", "the AI models and keys"),
    ("gmail", "Gmail"),
    ("drive", "Google Drive"),
    ("cloud", "Google Cloud projects"),
];
pub fn want_word(w: &str) -> String {
    WANTS.iter().find(|x| x.0 == w).map_or_else(|| w.to_string(), |x| x.1.to_string())
}
pub fn granted(g: &Grants, w: &str) -> bool {
    match w {
        "models" => g.models,
        "gmail" => g.gmail,
        "drive" => g.drive,
        "cloud" => g.cloud,
        _ => false,
    }
}

/// Which app they mean, and its entry in Settings (none for one that's part of Archmarshal).
pub async fn pick(said: Option<&Value>) -> Res<(LiveApp, Option<AppEntry>)> {
    let q = text(said, 300);
    let all = live_apps().await;
    if q.is_empty() {
        refuse!("Say which app: its name, id or address (apps_list).");
    }
    let low = q.to_lowercase();
    let low = low.trim_end_matches('/');
    let named: Vec<&LiveApp> = all.iter().filter(|a| a.name.to_lowercase().contains(low)).collect();
    let app = all
        .iter()
        .find(|a| a.id.to_lowercase() == low)
        .or_else(|| all.iter().find(|a| !a.url.is_empty() && a.url.to_lowercase() == low))
        .or_else(|| all.iter().find(|a| a.name.to_lowercase() == low))
        .or(if named.len() == 1 { Some(named[0]) } else { None });
    let Some(app) = app else {
        refuse!("There is no app \"{}\". apps_list shows the ones there are.", js::cut(&q, 80));
    };
    let entry = if app.built_in { None } else { read_settings().apps.iter().find(|e| e.url == app.url).cloned() };
    Ok((app.clone(), entry))
}
pub fn built_in(a: &LiveApp) -> Fail {
    refused(format!(
        "{} is part of Archmarshal: it's always there, and isn't started, stopped, added or removed.",
        a.name
    ))
}
pub fn how(s: Option<&AppStart>) -> String {
    match s {
        Some(s) => format!("{}{}", s.command, if s.cwd.is_empty() { String::new() } else { format!(" in {}", s.cwd) }),
        None => String::new(),
    }
}
