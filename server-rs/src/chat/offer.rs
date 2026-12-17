// What a turn is offered: the apps that can help right now, Archmarshal's own tools, and the conductor's tasks.
use super::TurnRequest;
use crate::ai::Found;
use crate::apps::{LiveApp, LiveTool, live_apps, mail_app};
use crate::own::{Kind, OwnModel, own_app};
use crate::shared::network::ModelPlace;
use crate::shared::types::Chat;
use crate::talk::{talk_app, tuck};

#[cfg(test)]
thread_local! {
    pub static TEST_APPS: std::cell::RefCell<Option<Vec<LiveApp>>> = const { std::cell::RefCell::new(None) };
}

pub struct Offer {
    pub every_app: Vec<LiveApp>,
    pub usable: Vec<LiveApp>,
    pub kept: String,
    pub apps: Vec<LiveApp>,
    pub tools: Vec<LiveTool>,
}

/// What a turn is offered: the apps that can help right now (switched on, running, and for this model: mail isn't
/// shown to a model over the internet unless that's allowed), Archmarshal's own tools (own/tools), and for the
/// conductor its tasks beside them, with what it rarely needs as a list (talk/, tuck).
pub async fn offer(chat: &Chat, found: &Found, req: &TurnRequest) -> Offer {
    let talk = req.talk.as_ref();
    let plain = req.tools && req.code.is_none();
    // (A test's own apps, in place of the running ones and Archmarshal's own tools.)
    #[cfg(test)]
    if let Some(apps) = TEST_APPS.with_borrow(Clone::clone).filter(|_| plain && talk.is_none()) {
        let tools = apps.iter().flat_map(|a| a.tools.iter().filter(|t| !t.hidden && t.listed != Some(true)).cloned());
        let tools = tools.collect();
        return Offer { every_app: apps.clone(), usable: apps.clone(), kept: String::new(), apps, tools };
    }
    // (Mail gives the conductor its own set and guide, for driving it by voice: apps/mail.)
    let every_app: Vec<LiveApp> = if talk.is_some() || plain {
        live_apps()
            .await
            .into_iter()
            .map(|a| if talk.is_some() && a.id == "mail" { mail_app(Kind::Talk) } else { a })
            .collect()
    } else {
        vec![]
    };
    let offered = |a: &LiveApp| a.offered_to.as_ref().is_none_or(|f| f(&found.provider));
    let usable: Vec<LiveApp> = every_app.iter().filter(|a| a.enabled && a.running && offered(a)).cloned().collect();
    // The apps this model isn't given (Mail, for a model over the internet, unless Settings allows it): it's told, so it
    // says so instead of handing the request to a task that isn't given them either. (Seen on 2026-12-13: asked by
    // voice to find mail, a model without Mail's tools started a background task that could find nothing.)
    let withheld: Vec<&str> = every_app
        .iter()
        .filter(|a| a.enabled && a.running && a.offered_to.is_some() && !offered(a))
        .map(|a| a.name.as_str())
        .collect();
    let kept = if withheld.is_empty() {
        String::new()
    } else {
        format!(
            "\n\nNot open to you: {}. The user hasn't allowed models over the internet there. Asked for something in {}, say that in a sentence, and that Settings can allow it or a model on this computer can do it; don't start a task for it, and don't guess what's in there. You can still take the user there with go_to.",
            withheld.join(", "),
            if withheld.len() > 1 { "them" } else { "it" }
        )
    };
    // (Ollama also passes on to models of its own online.)
    let me = OwnModel {
        id: format!("{}::{}", found.provider.id, found.model),
        local: found.provider.place == ModelPlace::Here && !re!(r"(?i)[:-]cloud$").is_match(&found.model),
    };
    let apps = match talk {
        Some(t) if t.just == Some(true) => vec![],
        Some(t) => {
            let news = t.news.as_deref().is_some_and(|n| !n.is_empty());
            let mut all = vec![talk_app(&chat.id, t), own_app(Kind::Talk, !news, req.allow, Some(me))];
            all.extend(usable.iter().cloned());
            tuck(all)
        }
        None if plain => {
            let mut all = usable.clone();
            all.push(own_app(Kind::Chat, req.from.is_none(), req.allow, Some(me)));
            all
        }
        None => vec![],
    };
    // (Tools that are only for buttons on cards are never offered to the model.)
    let tools =
        apps.iter().flat_map(|a| a.tools.iter().filter(|t| !t.hidden && t.listed != Some(true)).cloned()).collect();
    Offer { every_app, usable, kept, apps, tools }
}
