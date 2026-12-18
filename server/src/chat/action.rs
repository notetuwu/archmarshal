// A button on a card that calls an app's tool directly, and what any tool is told besides its arguments.
use super::Screen;
use super::screen::view_of;
use crate::ai::{Found, find_model};
use crate::apps::{LiveApp, RunContext, live_apps};
use crate::base::*;
use crate::shared::protocol::{ActionDo, ModelKind, ToolContext, ToolModel};
use crate::shared::types::{ActionRef, ActionResult, Chat, ModelMessage, ModelRole, Part, ProviderKind};
use crate::store::{read_chat, write_chat};

/// What a tool is told besides its arguments: the chat, what the person picked to talk about (when it's this app's),
/// and the model that's answering.
pub fn context_for(chat: &Chat, app: Option<&LiveApp>, found: Option<&Found>, screen: Option<&Screen>) -> ToolContext {
    let focus = match (&chat.focus, app) {
        (Some(Some(f)), Some(a)) if f.app == a.id => Some(f.value.clone()),
        _ => None,
    };
    let model = found.map(|f| ToolModel {
        kind: match f.provider.kind {
            ProviderKind::Ollama => ModelKind::Ollama,
            ProviderKind::Claude => ModelKind::ClaudeCode,
            _ => f.provider.cloud.and_then(|c| ModelKind::parse(c.as_str())).unwrap_or(ModelKind::OpenaiCompatible),
        },
        base_url: f.provider.base_url.clone(),
        name: f.model.clone(),
        local: f.provider.local,
    });
    ToolContext { chat: chat.id.clone(), focus, model, by_person: None, view: app.and_then(|a| view_of(screen, &a.id)) }
}

/// A button on a card that calls one of the app's tools directly (Apply, Accept): the action is looked up in the saved
/// card, so only what the app put there can run. The tool's card replaces the one the button was on, and the model is
/// told what the person did, for the rest of the conversation.
pub async fn run_action(r: &ActionRef, model: &str, screen: Option<&Screen>) -> Res<ActionResult> {
    let gone = || fail!("That button isn't in this chat any more.");
    let mut chat = read_chat(&r.chat_id).ok_or_else(gone)?;
    let at = chat.messages.iter().enumerate().flat_map(|(i, m)| {
        m.parts.as_deref().unwrap_or_default().iter().enumerate().filter_map(move |(j, p)| match p {
            Part::Tool(t) if t.id == r.part_id => Some((i, j)),
            _ => None,
        })
    });
    let (mi, pi) = at.last().ok_or_else(gone)?;
    let Some(Part::Tool(part)) = chat.messages[mi].parts.as_ref().and_then(|p| p.get(pi)).cloned() else {
        return Err(gone());
    };
    let actions = match r.row {
        None => part.card.as_ref().and_then(|c| c.actions.as_ref()),
        Some(row) => part
            .card
            .as_ref()
            .and_then(|c| c.rows.as_ref())
            .and_then(|rows| usize::try_from(row).ok().and_then(|i| rows.get(i)))
            .and_then(|row| row.actions.as_ref()),
    };
    let action =
        actions.and_then(|a| usize::try_from(r.index).ok().and_then(|i| a.get(i))).cloned().ok_or_else(gone)?;
    let ActionDo::Call { tool, args, .. } = &action.act else { return Err(gone()) };
    let app = live_apps().await.into_iter().find(|a| a.id == part.app);
    let run = app.as_ref().and_then(|a| a.tools.iter().find(|t| t.name == format!("{}_{tool}", a.id)).cloned());
    let name = app.as_ref().map(|a| a.name.clone()).filter(|n| !n.is_empty());
    let (Some(app), Some(run)) = (app.filter(|a| a.running), run) else {
        bail!("{} isn't running, or no longer offers that.", name.unwrap_or_else(|| "The app".into()));
    };
    let found = find_model(model);
    let mut context = context_for(&chat, Some(&app), found.as_ref(), screen);
    context.by_person = Some(true);
    let ctx = RunContext { context, signal: Signal::timeout(180_000), status: Rc::new(|_| {}), ask: None };
    let out = (run.run)(args.clone().unwrap_or_default(), ctx).await?.result;
    let mut card_title = part.card.as_ref().map(|c| c.title.clone()).filter(|t| !t.is_empty());
    if let Some(card) = &out.card
        && let Some(Part::Tool(p)) = chat.messages[mi].parts.as_mut().and_then(|p| p.get_mut(pi))
    {
        p.card = Some(card.clone());
        card_title = Some(card.title.clone()).filter(|t| !t.is_empty());
    }
    let said = format!(
        "(I pressed \"{}\" on the card \"{}\". {} answered: {})",
        action.label,
        card_title.unwrap_or(part.label),
        app.name,
        js::cut(&out.text, 1500)
    );
    chat.history.push(ModelMessage { role: ModelRole::User, content: said, ..ModelMessage::default() });
    chat.history.push(ModelMessage { role: ModelRole::Assistant, content: "Noted.".into(), ..ModelMessage::default() });
    chat.updated_at = js::now();
    write_chat(&chat)?;
    Ok(ActionResult { app: app.id, card: out.card, open: out.open })
}
