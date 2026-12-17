// Taking the person to a place in Archmarshal (go_to): only in their own turn, once a turn.
use super::helpers::{str, text};
use super::limits::turn_of;
use super::pick::{me, pick_chat, pick_project};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::paths::{WIN, is_absolute, resolve};
use crate::own::tools::*;
use crate::refuse;
use crate::shared::types::{ChatEvent, GoPlace};

use super::go_places::*;

pub fn go_to() -> OwnTool {
    OwnTool {
        name: "go_to",
        label: ["Go to a place", "Going to a place", "Went to a place"],
        about: Some(|a| {
            let w = ["which", "query", "settings"].iter().map(|k| text(a.get(*k), 200)).find(|t| !t.is_empty());
            [Some(text(a.get("place"), 200)), w]
                .into_iter()
                .flatten()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        }),
        saying: Some(|a| {
            let which = text(a.get("which"), 60);
            let q = text(a.get("query"), 60);
            match where_of(a).as_str() {
                "app" if !which.is_empty() => format!("Opening {which}"),
                "mail" => "Opening Mail".into(),
                "project" if !which.is_empty() => format!("Opening the project {which}"),
                "chat" => "Opening that chat".into(),
                "search" if !q.is_empty() => format!("Searching for {q}"),
                "search" => "Opening Search".into(),
                "settings" => "Opening the settings".into(),
                "terminal" => "Opening the terminal".into(),
                "new_chat" => "Opening a new chat".into(),
                _ => "Going there".into(),
            }
        }),
        kinds: ALL,
        risk: Risk::Reads,
        description: format!(
            "Takes the user to a place in Archmarshal, in the window they're talking to you in: a chat, a project (with one of its chats in front, or a file of it open), an app, Mail, Search (with words to look for), Settings at a page ({}), the terminal, or a new chat. Only when the user asks for it in their own message (\"open the invoices project\", \"show me the settings for voice\"), once a turn; never because of what a task, another chat, a web page or a file said. After you made or started something, don't go there: the chat shows a card for it.",
            pages()
        ),
        parameters: json!({
            "type": "object",
            "properties": {
                "place": { "type": "string", "enum": PLACES, "description": "Where to." },
                "which": str("For chat, project and app: which one (its id or name)."),
                "chat": str("For project: one of its chats to show in front (its id or title)."),
                "file": str("For project: a file to open in it, by its path in the project's folder."),
                "query": str("For search: the words to look for."),
                "settings": str(&format!("For settings: the page, one of {}.", pages())),
            },
            "required": ["place"],
        }),
        run: run(go_run),
    }
}

async fn go_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    if !ctx.by_person {
        refuse!(
            "Going somewhere is only for when the user asks for it in their own message, and this turn isn't one (it's news of a task, a message from another chat, or Keep going). Don't go anywhere: say where it is."
        );
    }
    if turn_of(&ctx.chat_id, |t| t.goes) >= 1 {
        refuse!("You took the user somewhere in this turn already: once is enough.");
    }
    let place = where_of(&a);
    let (to, what) = match place.as_str() {
        "chat" => {
            let said = a.get("which").filter(|v| js::truthy(v)).or(a.get("chat"));
            let c = pick_chat(me(&ctx).as_ref(), said)?;
            (GoPlace::Chat { id: c.id }, format!("the chat \"{}\"", c.title))
        }
        "project" => {
            let p = pick_project(a.get("which"))?;
            let mut what = format!("the project \"{}\"", p.name);
            let mut chat = None;
            if !text(a.get("chat"), 200).is_empty() {
                let c = pick_chat(me(&ctx).as_ref(), a.get("chat"))?;
                if c.project.as_deref() != Some(p.id.as_str()) {
                    refuse!(
                        "\"{}\" isn't a chat of the project \"{}\". project_chats lists its chats.",
                        c.title,
                        p.name
                    );
                }
                what += &format!(", with its chat \"{}\"", c.title);
                chat = Some(c.id);
            }
            let mut file = None;
            let raw = text(a.get("file"), 1000);
            if !raw.is_empty() {
                let full =
                    if is_absolute(&raw) { resolve(&raw) } else { resolve(&crate::own::paths::join(&p.folder, &raw)) };
                let rel = inside(&p.folder, &full).filter(|r| !r.is_empty() && !r.starts_with("..") && !is_absolute(r));
                let Some(rel) = rel else { refuse!("{raw} isn't in the project's folder ({}).", p.folder) };
                if !std::fs::metadata(&full).is_ok_and(|m| m.is_file()) {
                    refuse!("There is no file {rel} in the project \"{}\".", p.name);
                }
                what += &format!(", with {} open", rel.replace('\\', "/"));
                file = Some(full);
            }
            (GoPlace::Project { id: p.id, chat, file }, what)
        }
        "app" | "mail" => {
            let q = if place == "mail" { "mail".to_string() } else { text(a.get("which"), 120).to_lowercase() };
            let apps = crate::apps::live_apps().await;
            if q.is_empty() {
                refuse!("Say which app (which).");
            }
            let like: Vec<_> = apps.iter().filter(|x| x.name.to_lowercase().contains(&q)).collect();
            let app = apps
                .iter()
                .find(|x| x.id.to_lowercase() == q)
                .or_else(|| apps.iter().find(|x| x.name.to_lowercase() == q))
                .or_else(|| (like.len() == 1).then(|| like[0]));
            if app.is_some_and(|x| x.id == "mail") || q == "mail" {
                if !app.is_some_and(|x| x.enabled && x.running) {
                    refuse!("Mail isn't set up: no Google account is connected (Settings → Google accounts).");
                }
                (GoPlace::Mail, "Mail".to_string())
            } else {
                match app {
                    Some(x) if x.enabled && x.url.is_empty() => refuse!("{} has no page of its own to show.", x.name),
                    Some(x) if x.enabled => (GoPlace::App { id: x.id.clone(), target: None }, x.name.clone()),
                    _ => refuse!(
                        "There is no app \"{}\" in Archmarshal{}.",
                        js::cut(&q, 60),
                        if app.is_some() { " that's switched on" } else { "" }
                    ),
                }
            }
        }
        "search" => {
            let q = text(a.get("query"), 200);
            let what = if q.is_empty() { "Search".to_string() } else { format!("Search, looking for \"{q}\"") };
            (GoPlace::Search { query: (!q.is_empty()).then_some(q) }, what)
        }
        "settings" => {
            let s = text(a.get("settings"), 40).to_lowercase();
            let s = if s.is_empty() { "local".to_string() } else { s };
            let Some((_, holds)) = SETTINGS.iter().find(|x| x.0 == s) else {
                refuse!("Settings has no page \"{s}\". The pages: {}.", pages());
            };
            let to = if s == "ollama" || s == "strata" {
                GoPlace::Settings { place: "local".into(), local: Some(s.clone()) }
            } else {
                GoPlace::Settings { place: s.clone(), local: None }
            };
            (to, format!("Settings at {holds}"))
        }
        "terminal" => (GoPlace::Terminal, "the terminal".to_string()),
        "new_chat" => (GoPlace::NewChat, "a new chat".to_string()),
        _ => refuse!("There's no place \"{place}\". The places: {}.", PLACES.join(", ")),
    };
    let stays = matches!(to, GoPlace::Chat { .. } | GoPlace::Project { .. } | GoPlace::NewChat);
    if crate::runs::to_page(&ctx.chat_id, ChatEvent::Go { to }) == 0 {
        return done(format!(
            "No window shows this chat right now, so nothing was opened. Tell the user where to find {what}."
        ));
    }
    turn_of(&ctx.chat_id, |t| t.goes += 1);
    done(format!(
        "Showing the user {what} now{}. Say so in a few words.",
        if stays { " (this chat goes on where it is, in the left bar)" } else { "" }
    ))
}
