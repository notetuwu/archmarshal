// Opening things on the person's desktop (desktop_open): a web page or a search in their own browser (a new tab, when
// it's open already), or a program of the Start menu by its name. Only those two: an address must be http(s), and a
// program one that the Start menu lists, so it never runs a file or a command a model made up.
use super::tools::local;
use super::{list, overlay, state};
use crate::base::proc::{self, Opts};
use crate::base::*;
use crate::own::ChatAllow;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::types::StrataEffort;

pub fn open_tool() -> OwnTool {
    OwnTool {
        name: "desktop_open",
        label: ["Open something", "Opening something", "Opened something"],
        about: Some(|a| ["url", "search", "app"].iter().find_map(|k| a.get(*k)?.as_str()).unwrap_or("").to_string()),
        saying: None,
        kinds: NOT_CODE,
        risk: Risk::ChangesTheComputer,
        description: "Opens something on the person's desktop: url (a web page, in a new tab of their own browser), search (a web search there, by its words), or app (a program of the Start menu, by its name: \"Obsidian\", \"Settings\"). Give one of them. Then read the window (desktop_read) and work it (desktop_act). Example: {\"search\": \"weather tomorrow\"}. Archmarshal asks the user itself when it must: just call it, don't ask first.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "url": str("A web address, http:// or https://."),
                "search": str("Words to search the web for."),
                "app": str("A program's name, as the Start menu shows it."),
            },
        }),
        run: run(|a, ctx| async move {
            let get = |k: &str| a.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
            let chat = ctx.chat_id.clone();
            let (ask, what) = if let Some(words) = get("search") {
                let q: String = url::form_urlencoded::byte_serialize(words.as_bytes()).collect();
                (format!("Search the web for \"{words}\" in your browser?"), What::Page(format!("https://www.google.com/search?q={q}")))
            } else if let Some(u) = get("url") {
                let page = page_of(u)?;
                (format!("Open {page} in your browser?"), What::Page(page))
            } else if let Some(name) = get("app") {
                let (name, id) = pick(&start_menu().await?, name)?;
                (format!("Open {name}?"), What::App(id))
            } else {
                refuse!("desktop_open needs one of url, search or app.");
            };
            let mut p = Proposal::new(ask, async move {
                overlay::join(&chat);
                match what {
                    What::Page(u) => crate::desktop::open_in_browser(&u).await?,
                    What::App(id) => {
                        // (Explorer opens what the Start menu lists, Store apps too; its exit code says nothing.)
                        let at = format!("shell:AppsFolder\\{id}");
                        proc::run("explorer.exe", &[at], Opts { timeout: 10_000, ..Opts::default() }).await?;
                    }
                }
                sleep(1500).await;
                state::set_effort(&chat, Some(StrataEffort::Off));
                let front = list::open()?.into_iter().find(|w| w.foreground);
                Ok(OwnResult::text(match front {
                    Some(w) => format!("Opened. In front now: \"{}\" ({}). Read it with desktop_read.", w.title, w.exe),
                    None => "Opened. It may still be starting: desktop_windows lists what's open.".to_string(),
                }))
            });
            p.free = Some(if local(&ctx) { ChatAllow::Edits } else { ChatAllow::All });
            Ok(p.into())
        }),
    }
}

enum What {
    Page(String),
    App(String),
}

/// The address, checked: the web's only ("example.com" becomes https).
pub fn page_of(u: &str) -> Res<String> {
    let full = if u.contains("://") { u.to_string() } else { format!("https://{u}") };
    match url::Url::parse(&full) {
        Ok(p) if !u.contains('\\') && matches!(p.scheme(), "http" | "https") && p.host().is_some() => Ok(p.to_string()),
        _ => refuse!("\"{u}\" isn't a web address (http:// or https://)."),
    }
}

/// What the Start menu lists: each program's name and id.
async fn start_menu() -> Res<Vec<(String, String)>> {
    let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | % { $_.Name + \"`t\" + $_.AppID }";
    let o = Opts { timeout: 20_000, ..Opts::default() };
    let ran = proc::run("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", script], o).await?;
    let all = ran.out();
    Ok(all.lines().filter_map(|l| l.trim().split_once('\t')).map(|(n, i)| (n.to_string(), i.to_string())).collect())
}

/// The program meant: that very name, else the shortest that starts with it, else the shortest that holds it.
pub fn pick(all: &[(String, String)], name: &str) -> Res<(String, String)> {
    let want = name.to_lowercase();
    let mut found: Vec<_> = all.iter().filter(|(n, _)| n.to_lowercase().contains(&want)).collect();
    found.sort_by_key(|(n, _)| (!n.to_lowercase().starts_with(&want), n.len()));
    match found.first() {
        Some((n, id)) => Ok((n.clone(), id.clone())),
        None => refuse!("The Start menu has no program called \"{name}\"."),
    }
}
