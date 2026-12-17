// Adding an app, from the catalog or by its address (app_add), and taking one out of the list (app_remove).
use super::helpers::{WANTS, arg, built_in, granted, how, local, pick, port_of, str, text, want_word};
use crate::apps::{catalog_entry, catalog_install, catalog_view, live_apps, manifest_of};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::proxy::{drop_proxy, proxy_ports};
use crate::refuse;
use crate::shared::types::AppStart;
use crate::store::{read_settings, write_settings};

pub fn add() -> OwnTool {
    OwnTool {
        name: "app_add",
        label: ["Add an app", "Adding an app", "Added an app"],
        about: Some(|a| {
            let c = arg(a, "catalog");
            if c.is_empty() { arg(a, "address") } else { c }
        }),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Adds an app to Archmarshal, as Settings → Apps does: one of the catalog (catalog: its id; it's downloaded from GitHub, built, added and started, in the background), or one that runs already, by its address (address: like http://127.0.0.1:4100; it must answer as an app). The user is asked first, with what will be downloaded or run. A new app may use nothing it would like (AI models, Gmail, Drive) until the user grants it in Settings → Apps.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "catalog": str("The id of an app of the catalog (apps_list)."),
                "address": str("Or: the address an app answers at, like http://127.0.0.1:4100 (no path)."),
            },
        }),
        run: run(add_run),
    }
}

fn s(v: &Value, k: &str) -> String {
    v.get(k).map(js::text).unwrap_or_default()
}
fn is(v: &Value, k: &str) -> bool {
    v.get(k).is_some_and(js::truthy)
}

async fn add_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    if !arg(&a, "catalog").is_empty() {
        return from_catalog(&a).await;
    }
    let url = text(a.get("address"), 300).trim_end_matches('/').to_string();
    if url.is_empty() {
        refuse!("Say which app: catalog (an id of the catalog) or address.");
    }
    if !re!(r"^https?://[^\s/]+(:\d+)?$").is_match(&url) {
        refuse!("An address looks like http://127.0.0.1:4100 (no path after it).");
    }
    let here = local(&url);
    let port = port_of(&url);
    if here && (port == crate::share::api_port() || proxy_ports().contains(&port)) {
        refuse!("{url} is Archmarshal's own address, not an app's.");
    }
    if read_settings().apps.iter().any(|e| e.url == url) {
        return done(format!("The app at {url} is in the list already (apps_list)."));
    }
    let looked = manifest_of(&url, true).await;
    let Some(m) = looked.manifest else {
        refuse!("Nothing to add at {url}: {}.", looked.problem);
    };
    if let Some(twin) = live_apps().await.into_iter().find(|x| !x.built_in && x.id == m.id) {
        return done(format!("{} is in the list already, at {}.", m.name, twin.url));
    }
    let launch = if here { m.launch.clone() } else { None };
    let tools = m.tools.iter().filter(|t| t.hidden != Some(true)).count();
    let wants: Vec<String> = m.wants.iter().map(|w| want_word(w.as_str())).collect();
    let ask = format!(
        "Add {} ({url}) to Archmarshal? It offers {tools} tool{} to the chat{}{}.{}{}",
        m.name,
        if tools == 1 { "" } else { "s" },
        if m.page.is_some() { " and a page of its own" } else { "" },
        match &launch {
            Some(l) => format!(
                ", and Archmarshal will start it when it isn't running (now and whenever Archmarshal starts) with {}, hidden",
                how(Some(&AppStart { cwd: l.cwd.clone(), command: l.command.clone(), auto: true }))
            ),
            None => String::new(),
        },
        if wants.is_empty() {
            String::new()
        } else {
            format!(" It would like {}: it gets none of that until you grant it in Settings → Apps.", wants.join(", "))
        },
        if here { "" } else { " This address isn't on this computer: what the chat asks it leaves your machine." }
    );
    Ok(Proposal::new(ask, async move {
        let now = read_settings().apps.clone();
        if now.iter().any(|e| e.url == url) {
            return Ok(OwnResult::text(format!("The app at {url} is in the list already.")));
        }
        let again = manifest_of(&url, true).await;
        if again.manifest.as_ref().map(|x| &x.id) != Some(&m.id)
            || again.manifest.as_ref().and_then(|x| x.launch.clone()) != m.launch
        {
            refuse!("What answers at {url} changed since the user was asked: nothing was added. Ask again.");
        }
        let mut list = serde_json::to_value(&now)?;
        let mut entry = json!({
            "url": url,
            "enabled": true,
            "grants": { "models": false, "gmail": false, "drive": false, "cloud": false },
        });
        if let Some(l) = &launch {
            entry["start"] = json!({ "cwd": l.cwd, "command": l.command, "auto": true });
        }
        if let Some(arr) = list.as_array_mut() {
            arr.push(entry);
        }
        write_settings(&json!({ "apps": list }))?;
        Ok(OwnResult::text(format!(
            "{} is added: its tools are the chat's from the next message, and it shows under Apps in the left bar{}. It may use nothing it would like until the user grants it in Settings → Apps: tell them.",
            m.name,
            if m.page.is_some() { " with its page" } else { "" }
        )))
    })
    .into())
}

async fn from_catalog(a: &Args) -> Res<Answer> {
    let q = text(a.get("catalog"), 80).to_lowercase();
    let view = catalog_view().await;
    let view = view.as_array().cloned().unwrap_or_default();
    let v = view
        .iter()
        .find(|c| s(c, "id") == q)
        .or_else(|| view.iter().find(|c| s(c, "name").to_lowercase() == q))
        .cloned();
    let c = v.as_ref().and_then(|v| catalog_entry(&s(v, "id")));
    let (Some(v), Some(c)) = (v, c) else {
        let all: Vec<String> = view.iter().map(|x| format!("{} ({})", s(x, "name"), s(x, "id"))).collect();
        refuse!(
            "The catalog has no app \"{q}\". It has: {}.",
            if all.is_empty() { "nothing".to_string() } else { all.join(", ") }
        );
    };
    let name = s(&c, "name");
    if is(&v, "added") {
        return done(format!("{name} is in the list already (apps_list)."));
    }
    if let Some(job) = v.get("job").filter(|j| js::truthy(j) && !is(j, "done")) {
        return done(format!("{name} is being installed already: {}", s(job, "step")));
    }
    let build: Vec<String> =
        c.get("build").and_then(Value::as_array).map(|b| b.iter().map(js::text).collect()).unwrap_or_default();
    let ask = format!(
        "Install {name} from {}: download it into {} (git clone){}, build it ({}), add it to Archmarshal and start it with {}, hidden in the background, now and whenever Archmarshal starts? It may use nothing it would like until you grant it in Settings → Apps.",
        s(&c, "repo"),
        s(&v, "dir"),
        if is(&v, "installed") { " (it's there already, so it's only built)" } else { "" },
        build.join(", then "),
        s(&c, "start")
    );
    let id = s(&c, "id");
    Ok(Proposal::new(ask, async move {
        catalog_install(&id)?;
        Ok(OwnResult::text(format!(
            "Installing {name} has begun, in the background (downloading, building, then starting it); it takes a few minutes. apps_list shows how far it is. Tell the user, and that they decide in Settings → Apps what it may use."
        )))
    })
    .into())
}

pub fn remove() -> OwnTool {
    OwnTool {
        name: "app_remove",
        label: ["Remove an app", "Removing an app", "Removed an app"],
        about: Some(|a| arg(a, "app")),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Takes an app out of Archmarshal's list: its tools leave the chat and its page the left bar, with what it was granted and how Archmarshal starts it. The app itself, its folder and its data stay as they are (it keeps running if it is). The user is asked first.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "app": str("The app's name, id or address (apps_list).") },
            "required": ["app"],
        }),
        run: run(remove_run),
    }
}

async fn remove_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let (app, entry) = pick(a.get("app")).await?;
    let Some(entry) = entry.filter(|_| !app.built_in) else { return Err(built_in(&app)) };
    let given: Vec<String> = WANTS.iter().filter(|w| granted(&entry.grants, w.0)).map(|w| want_word(w.0)).collect();
    let goes: Vec<String> = [
        if given.is_empty() { String::new() } else { format!("what you granted it ({})", given.join(", ")) },
        match &entry.start {
            Some(st) => format!("how Archmarshal starts it ({})", how(Some(st))),
            None => String::new(),
        },
    ]
    .into_iter()
    .filter(|x| !x.is_empty())
    .collect();
    let ask = format!(
        "Remove {} ({}) from Archmarshal? Its tools leave the chat{}{}. The app itself, its folder and its data stay as they are{}.",
        app.name,
        app.url,
        if app.page.is_empty() { "" } else { " and its page the left bar" },
        if goes.is_empty() {
            String::new()
        } else {
            format!("; {} go{} with it", goes.join(" and "), if goes.len() == 1 { "es" } else { "" })
        },
        if app.running { ", and it keeps running" } else { "" }
    );
    Ok(Proposal::new(ask, async move {
        let now = read_settings().apps.clone();
        if !now.iter().any(|e| e.url == entry.url) {
            return Ok(OwnResult::text(format!("{} isn't in the list (any more).", app.name)));
        }
        let left: Vec<_> = now.into_iter().filter(|e| e.url != entry.url).collect();
        write_settings(&json!({ "apps": left }))?;
        drop_proxy(&entry.url);
        Ok(OwnResult::text(format!(
            "{} is removed from Archmarshal. The app itself and its data are as they were{}; adding it again (app_add with {}) brings it back, with nothing granted.",
            app.name,
            if app.running { ", and it still runs" } else { "" },
            app.url
        )))
    })
    .into())
}
