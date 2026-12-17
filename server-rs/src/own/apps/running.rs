// Starting, stopping and restarting an app (app_start, app_stop, app_restart), each asked first.
use super::helpers::{arg, built_in, how, pick, str};
use super::programs::{end_at, program_at};
use crate::apps::{restart_app, start_app};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::types::AppEntry;
use crate::store::read_settings;

fn tool(name: &'static str, label: [&'static str; 3], description: &str, f: Run) -> OwnTool {
    OwnTool {
        name,
        label,
        about: Some(|a| arg(a, "app")),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: description.into(),
        parameters: json!({
            "type": "object",
            "properties": { "app": str("The app's name, id or address (apps_list).") },
            "required": ["app"],
        }),
        run: f,
    }
}
fn v(version: &str) -> String {
    if version.is_empty() { String::new() } else { format!(" ({version})") }
}
fn entry_now(url: &str) -> Option<AppEntry> {
    read_settings().apps.iter().find(|e| e.url == url).cloned()
}

pub fn start() -> OwnTool {
    tool(
        "app_start",
        ["Start an app", "Starting an app", "Started an app"],
        "Starts an app that isn't running, the way Archmarshal starts it (its start command, set in Settings → Apps: hidden, in the background), and waits until it answers (an app that builds itself first can take a couple of minutes). The user is asked first, with the command.",
        run(start_run),
    )
}
async fn start_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let (app, entry) = pick(a.get("app")).await?;
    let Some(entry) = entry.filter(|_| !app.built_in) else { return Err(built_in(&app)) };
    if !entry.enabled {
        refuse!("{} is switched off in Settings → Apps: the user switches it on there.", app.name);
    }
    if app.running {
        return done(format!("{} is running already{}.", app.name, v(&app.version)));
    }
    if entry.start.as_ref().is_none_or(|s| s.command.is_empty()) {
        refuse!(
            "How {0} is started isn't set, so Archmarshal can't start it. The user sets that in Settings → Apps ({0}'s details, \"How it's started\"), or starts it the way they usually do.",
            app.name
        );
    }
    let was = how(entry.start.as_ref());
    let ask = format!(
        "Start {}? Archmarshal runs {was}, hidden in the background, and waits until it answers at {}.",
        app.name, app.url
    );
    Ok(Proposal::new(ask, async move {
        let now = entry_now(&entry.url);
        let Some(now) = now.filter(|n| n.start.is_some() && how(n.start.as_ref()) == was) else {
            refuse!("How {} is started changed since the user was asked: nothing was run. Ask again.", app.name);
        };
        match start_app(&now).await {
            Ok(r) => Ok(OwnResult::text(if r.started {
                format!("{} is running{}: started in the background, no window.", app.name, v(&r.version))
            } else {
                format!("{} was running already.", app.name)
            })),
            Err(e) => refuse!("{} didn't come up: {}", app.name, e.message),
        }
    })
    .into())
}

pub fn stop() -> OwnTool {
    tool(
        "app_stop",
        ["Stop an app", "Stopping an app", "Stopped an app"],
        "Stops an app that runs on this computer: ends the one program that answers at its address (by its process id), with what that program started. The user is asked first, with the program. An app on another computer isn't stopped from here.",
        run(stop_run),
    )
}
async fn stop_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let (app, entry) = pick(a.get("app")).await?;
    let Some(entry) = entry.filter(|_| !app.built_in) else { return Err(built_in(&app)) };
    let Some((pid, name)) = program_at(&app).await? else {
        return done(format!("Nothing answers at {}: {} isn't running.", app.url, app.name));
    };
    let again = match &entry.start {
        Some(s) => format!("It can be started again (Archmarshal runs {}).", how(Some(s))),
        None => "Archmarshal can't start it again: how it's started isn't set.".into(),
    };
    let ask = format!(
        "Stop {}: end the program {name} (process {pid}) that answers at {}, with what it started? {again}",
        app.name, app.url
    );
    Ok(Proposal::new(ask, async move {
        end_at(&app, pid).await?;
        Ok(OwnResult::text(format!(
            "{} is stopped (the program {name}, process {pid}, was ended).{}",
            app.name,
            if entry.start.is_some() { " app_start starts it again." } else { "" }
        )))
    })
    .into())
}

pub fn restart() -> OwnTool {
    tool(
        "app_restart",
        ["Restart an app", "Restarting an app", "Restarted an app"],
        "Restarts a running app: one that can restart itself is asked to (it may build itself first, picking up an update); another is stopped (its program, by process id) and started again the way Archmarshal starts it. The user is asked first.",
        run(restart_run),
    )
}
async fn restart_run(a: Args, _ctx: OwnContext) -> Res<Answer> {
    let (app, entry) = pick(a.get("app")).await?;
    let Some(entry) = entry.filter(|_| !app.built_in) else { return Err(built_in(&app)) };
    if !app.running {
        refuse!("{} isn't running: app_start starts it.", app.name);
    }
    if app.restart {
        let ask = format!(
            "Restart {}? It's asked to end and start again (it may build itself first, which can take a few minutes).",
            app.name
        );
        return Ok(Proposal::new(ask, async move {
            match restart_app(&app.url, &app.name).await {
                Ok(r) => Ok(OwnResult::text(format!(
                    "{} is running again{}{}.",
                    app.name,
                    v(&r.version),
                    if r.rebuilt { ", built afresh" } else { "" }
                ))),
                Err(e) => refuse!("{}", e.message),
            }
        })
        .into());
    }
    if entry.start.as_ref().is_none_or(|s| s.command.is_empty()) {
        refuse!(
            "{} can't restart itself, and how it's started isn't set: the user restarts it the way they usually do, or sets how it's started in Settings → Apps.",
            app.name
        );
    }
    let Some((pid, name)) = program_at(&app).await? else {
        refuse!("Nothing answers at {} right now: app_start starts it.", app.url);
    };
    let was = how(entry.start.as_ref());
    let ask = format!(
        "Restart {}: end the program {name} (process {pid}) that answers at {}, then start it again with {was}, hidden in the background?",
        app.name, app.url
    );
    Ok(Proposal::new(ask, async move {
        end_at(&app, pid).await?;
        let Some(now) = entry_now(&entry.url).filter(|n| n.start.is_some() && how(n.start.as_ref()) == was) else {
            refuse!(
                "{} was stopped, but how it's started changed meanwhile, so it wasn't started again. Ask the user.",
                app.name
            );
        };
        match start_app(&now).await {
            Ok(r) => Ok(OwnResult::text(format!("{} was stopped and is running again{}.", app.name, v(&r.version)))),
            Err(e) => refuse!("{} was stopped, but didn't come up again: {}", app.name, e.message),
        }
    })
    .into())
}
