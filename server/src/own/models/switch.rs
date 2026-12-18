// The model this chat answers with (model_switch), told to the page through the turn.
use super::helpers::{str, text};
use super::pick::{chat_model, pick_model};
use crate::base::*;
use crate::own::reach::reach;
use crate::own::tools::*;
use crate::refuse;
use crate::shared::network::ModelPlace;
use crate::shared::types::ChatEvent;

pub fn switch_chat() -> OwnTool {
    OwnTool {
        name: "model_switch",
        label: ["Switch this chat's model", "Switching this chat's model", "Switched this chat's model"],
        about: Some(|a| text(a.get("model"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Switches the model THIS chat answers with (as the model menu under the message box does), from the user's next message on; this answer still comes from the current one. The user is asked first. For the model a new chat starts with, use model_default.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "model": str("The model: its name or id, or words of its name (\"haiku\", \"qwen 8b\").") },
            "required": ["model"],
        }),
        run: run(|a, ctx| async move {
            let was = chat_model(&ctx.chat_id);
            let m = pick_model(a.get("model"), &was, None).await?;
            if m.id == was {
                return done(format!("This chat answers with {} already.", m.name));
            }
            let models = (reach().models)().await.models;
            let before = models.iter().find(|x| x.id == was);
            let note = if m.starts == Some(true) {
                " Strata isn't running it: the next message starts it in place of the model Strata runs now.".to_string()
            } else if m.place == ModelPlace::Online
                && before.is_none_or(|b| b.place != ModelPlace::Online || b.provider_id != m.provider_id)
            {
                format!(" The conversation then goes to {}.", m.provider)
            } else {
                String::new()
            };
            let from = match before {
                Some(b) => format!("{} ({})", b.name, b.provider),
                None if !was.is_empty() => was.clone(),
                None => "its model".into(),
            };
            let ask = format!(
                "Switch this chat from {from} to {} ({})? It answers with it from your next message on.{note}",
                m.name, m.provider
            );
            Ok(Proposal::new(ask, async move {
                let ev = ChatEvent::Setting { id: "chat.model".into(), value: Value::String(m.id.clone()), server: None };
                if !(reach().tell_page)(&ctx.chat_id, ev) {
                    refuse!(
                        "No page of this chat is open to switch its model menu. Tell the user to pick the model in the menu under the message box."
                    );
                }
                Ok(OwnResult::text(format!(
                    "This chat answers with {} ({}) from the user's next message on (this answer still comes from the model it started with).",
                    m.name, m.provider
                )))
            })
            .into())
        }),
    }
}
