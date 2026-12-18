// Seeing the apps, what each offers, and the catalog (apps_list).
use super::helpers::{granted, how, want_word};
use crate::apps::{catalog_view, live_apps};
use crate::base::*;
use crate::own::tools::*;
use crate::store::read_settings;

pub fn list() -> OwnTool {
    OwnTool {
        name: "apps_list",
        label: ["Look at the apps", "Looking at the apps", "Looked at the apps"],
        about: None,
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: "Archmarshal's apps: each one's name, id and address, whether it's on and running (or why not), its version, how many tools it offers the chat and which, whether it has a page, how Archmarshal starts it, and what it would like to use and was granted. Then the catalog: apps Archmarshal knows where to get, and an install under way. What an app may use is the user's to decide in Settings → Apps; no tool changes it.".into(),
        parameters: json!({ "type": "object", "properties": {} }),
        run: run(|_a, _ctx| async move { done(list_text().await) }),
    }
}

async fn list_text() -> String {
    let all = live_apps().await;
    let entries = read_settings().apps.clone();
    let rows: Vec<String> = all
        .iter()
        .map(|a| {
            let e = entries.iter().find(|x| x.url == a.url);
            let tools: Vec<&str> = a.tools.iter().filter(|t| !t.hidden).map(|t| t.name.as_str()).collect();
            let state = if a.built_in {
                "part of Archmarshal, always there".to_string()
            } else if !a.enabled {
                "switched off (Settings → Apps)".into()
            } else if a.running {
                format!("running{}", if a.version.is_empty() { String::new() } else { format!(" ({})", a.version) })
            } else {
                format!("not running: {}", a.problem)
            };
            let n = tools.len();
            let parts = [
                format!(
                    "- {} (id {}{}): {state}",
                    a.name,
                    a.id,
                    if a.built_in { String::new() } else { format!(", at {}", a.url) }
                ),
                if n > 0 {
                    format!(
                        "{n} tool{} ({}{})",
                        if n == 1 { "" } else { "s" },
                        tools.iter().take(12).copied().collect::<Vec<_>>().join(", "),
                        if n > 12 { ", …" } else { "" }
                    )
                } else if a.running || a.built_in {
                    "no tools".into()
                } else {
                    String::new()
                },
                if a.page.is_empty() { String::new() } else { "a page of its own".into() },
                if a.built_in {
                    String::new()
                } else {
                    match e.and_then(|e| e.start.as_ref()) {
                        Some(s) => format!(
                            "Archmarshal starts it with {}{}",
                            how(Some(s)),
                            if s.auto { ", also when Archmarshal starts" } else { "" }
                        ),
                        None => "how it's started isn't set".into(),
                    }
                },
                match e {
                    Some(e) if !a.wants.is_empty() => format!(
                        "would like {}",
                        a.wants
                            .iter()
                            .map(|w| format!(
                                "{} ({})",
                                want_word(w),
                                if granted(&e.grants, w) { "granted" } else { "not granted" }
                            ))
                            .collect::<Vec<_>>()
                            .join(", ")
                    ),
                    _ => String::new(),
                },
            ];
            parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("; ")
        })
        .collect();
    let shop = shop_lines(&catalog_view().await);
    format!(
        "Apps:\n{}\n\nThe catalog (apps Archmarshal knows where to get; app_add installs one):\n{}\n\nWhat an app may use (AI models and keys, Gmail, Drive, Google Cloud) is the user's to decide, in Settings → Apps: no tool changes it, so tell them where if they ask.",
        rows.join("\n"),
        if shop.is_empty() { "(nothing)" } else { &shop }
    )
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).map(js::text).unwrap_or_default()
}
fn is(v: &Value, k: &str) -> bool {
    v.get(k).is_some_and(js::truthy)
}
/// The catalog's lines (none when it can't be read now).
fn shop_lines(view: &Value) -> String {
    let Some(list) = view.as_array() else { return String::new() };
    list.iter()
        .map(|c| {
            let state = if is(c, "added") {
                "In the list already.".to_string()
            } else if is(c, "installed") {
                format!("Downloaded into {}, not in the list.", s(c, "dir"))
            } else {
                "Not installed.".into()
            };
            let job = match c.get("job").filter(|j| js::truthy(j)) {
                Some(j) if is(j, "done") && is(j, "error") => {
                    format!(" The last {} failed: {}", s(j, "action"), s(j, "error").split('\n').next().unwrap_or(""))
                }
                Some(j) if is(j, "done") => format!(" {}", s(j, "step")),
                Some(j) => format!(" Under way: {}", s(j, "step")),
                None => String::new(),
            };
            format!(
                "- {} (id {}): {} From {}, answers at {}. {state}{job}",
                s(c, "name"),
                s(c, "id"),
                s(c, "description"),
                s(c, "repo"),
                s(c, "url")
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}
