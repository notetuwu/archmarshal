// Taking an app out of the list (app_remove).
use super::helpers::{WANTS, arg, built_in, granted, how, pick, str, want_word};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::proxy::drop_proxy;
use crate::store::{read_settings, write_settings};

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
