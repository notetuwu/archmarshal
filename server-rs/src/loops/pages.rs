// Which pages are the project's: the one its own start script serves (or its index.html), or those the builder opened.
use super::base::E;
use super::command::{answers, command, free_port, local_urls};
use crate::base::{Signal, go, sleep};
use crate::shared::types::{Part, Role};
use crate::store::{read_chat, read_settings};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::path::Path;
use std::rc::Rc;
use url::Url;

/// The ports of this computer that are never the project's: the model servers' (Strata, Ollama, the others on their
/// usual ports, the ones added by hand) and Archmarshal's own (its API, the apps it shows).
fn not_the_projects() -> HashSet<String> {
    let ai = read_settings().ai.clone();
    let mut list: HashSet<String> = HashSet::new();
    list.insert(crate::share::api_port().to_string());
    list.extend(crate::proxy::proxy_ports().iter().map(u16::to_string));
    if let Some(p) = std::env::var("API_PORT").ok().filter(|p| !p.is_empty()) {
        list.insert(p);
    }
    let known = crate::ai::known_local().iter().map(|(_, _, base)| base.to_string());
    let all =
        [ai.strata_url, ai.ollama_url].into_iter().chain(ai.servers.iter().map(|x| x.base_url.clone())).chain(known);
    for u in all {
        if let Ok(at) = Url::parse(&u) {
            list.insert(
                at.port().map_or_else(|| (if at.scheme() == "https" { "443" } else { "80" }).into(), |p| p.to_string()),
            );
        }
    }
    list
}
fn trim_end(u: &str) -> String {
    u.trim_end_matches(['.', ',', ';', ':', '!']).to_string()
}

/// The pages the builder opened in its browser lately, and those on this computer that a command it ran in this round
/// named, as far as they still answer: a few, the ones it opened itself first. Of the pages served on this computer
/// only what was started during the round counts (a port something listened on before is another program's, the
/// person's other projects among them), and never a model server's page or one of Archmarshal's own.
pub async fn pages_of(e: &E, r: usize) -> Vec<String> {
    let started = e.round(r, |r| r.started_at);
    let others = not_the_projects();
    let mut named: Vec<String> = Vec::new();
    for msg in read_chat(&e.chat_id).map(|c| c.messages).unwrap_or_default() {
        if msg.role != Role::Assistant || msg.at < started - 1000 {
            continue;
        }
        for p in msg.parts.iter().flatten() {
            let Part::Code(p) = p else { continue };
            if p.tool.contains("browser_") {
                continue;
            }
            let out = p.output.as_deref().unwrap_or("");
            let text = format!("{}\n{}", p.command.as_deref().unwrap_or(""), crate::base::js::cut(out, 3000));
            named.extend(local_urls(&text).iter().map(|u| trim_end(u)));
        }
    }
    named.reverse();
    let before = e.with(|s| s.ports_before.clone());
    let mut seen = HashSet::new();
    let mut up: Vec<String> = Vec::new();
    for u in crate::code::browser::pages_of(&e.chat_id).into_iter().chain(named) {
        if !seen.insert(u.clone()) {
            continue;
        }
        if up.len() >= 3 {
            break;
        }
        let Ok(at) = Url::parse(&u) else { continue };
        // (A file of the copy: the browser itself refuses any other.)
        if at.scheme() == "file" {
            up.push(u);
            continue;
        }
        let Some(port) = at.port().map(|p| p.to_string()) else { continue };
        let Some(before) = &before else { continue };
        if before.contains(&port) || others.contains(&port) {
            continue;
        }
        if answers(&u).await {
            up.push(u);
        }
    }
    up
}

/// pkg.scripts[name], when it's text.
pub fn script(pkg: &Value, name: &str) -> Option<String> {
    pkg.get("scripts")?.get(name)?.as_str().map(String::from)
}

/// The project's own page, up for as long as `use_` looks at it: served by its own start script (started here, on a
/// port of its own where it takes one, and ended after), or its index.html opened as a file. Answers whether there was
/// one, and the script that was tried.
pub async fn with_page(
    folder: &str,
    pkg: &Value,
    signal: &Signal,
    use_: impl AsyncFn(String, String),
) -> (bool, Option<String>) {
    let script = ["start", "dev", "serve", "preview"].into_iter().find(|s| self::script(pkg, s).is_some());
    let page =
        ["index.html", "public/index.html", "dist/index.html"].into_iter().find(|f| Path::new(folder).join(f).exists());
    if let Some(script) = script {
        let port = free_port();
        let ender = signal.child();
        let said = Rc::new(RefCell::new(String::new()));
        let ended = Rc::new(Cell::new(false));
        {
            let (said, ended, ender, folder) = (said.clone(), ended.clone(), ender.clone(), folder.to_string());
            go(async move {
                let cmd = format!("npm run {script}");
                let port = port.to_string();
                let tell = |out: &str| {
                    if let Some(u) = local_urls(out).last() {
                        *said.borrow_mut() = trim_end(u);
                    }
                };
                let env = [("PORT", port.as_str()), ("BROWSER", "none")];
                command(&cmd, &folder, 150_000, &env, Some(&tell), Some(&ender)).await;
                ended.set(true);
            });
        }
        let mut seen = String::new();
        for _ in 0..40 {
            if !seen.is_empty() || ended.get() || signal.aborted() {
                break;
            }
            sleep(750).await;
            let first = said.borrow().clone();
            for u in [first, format!("http://127.0.0.1:{port}")] {
                if !u.is_empty() && seen.is_empty() && answers(&u).await {
                    seen = u;
                }
            }
        }
        if !seen.is_empty() && !signal.aborted() {
            use_(seen.clone(), format!("“npm run {script}”")).await;
        }
        ender.abort("ended");
        if !seen.is_empty() {
            return (true, Some(script.into()));
        }
    }
    let script = script.map(String::from);
    if let Some(page) = page
        && !signal.aborted()
    {
        let url = Url::from_file_path(Path::new(folder).join(page)).map(String::from).unwrap_or_default();
        use_(url, page.into()).await;
        return (true, script);
    }
    (false, script)
}
