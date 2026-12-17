// One tool call: Archmarshal's own tools, deep research, the browser's and the loop's, and the models list.
use super::common::{Said, Token, refused};
use super::own_calls::own_call;
use crate::base::*;
use crate::shared::network::ModelPlace;

pub async fn call(t: &Rc<Token>, name: &str, a: &Value, use_id: &str) -> Res<Said> {
    // Archmarshal's own tools: what changes something asks the person in this call's step (harness::try_ask_step);
    // in Keep going nobody is asked, and only what needs no asking is done.
    let lp = crate::store::chat_info(&t.chat_id).is_some_and(|c| c.loop_status.is_some());
    if crate::own::is_own_mcp(name) && (!lp || crate::own::unasked_chat_tools().iter().any(|u| u == name)) {
        let args = a.as_object().cloned().unwrap_or_default();
        let ask: Option<crate::apps::AskPerson> = if lp {
            None
        } else {
            let (chat, name, use_id) = (t.chat_id.clone(), name.to_string(), use_id.to_string());
            Some(Rc::new(move |question: String| {
                let (chat, name, use_id) = (chat.clone(), name.clone(), use_id.clone());
                Box::pin(async move { crate::code::harness::try_ask_step(&chat, &name, &use_id, &question).await })
            }))
        };
        return match crate::own::own_mcp_call(&t.chat_id, name, args, ask, Some(&t.stop)).await {
            Ok(done) => Ok(Said::Text(done.result.text)),
            Err(e) if e.is("OwnRefused") => Err(refused(e.message)),
            Err(e) => Err(refused(format!("That didn't work: {}", e.message))),
        };
    }
    let research = if name == "deep_research" { t.research.borrow().clone() } else { None };
    if let Some(research) = research {
        let text = |k: &str| if js::truthy(&a[k]) { js::trim(&js::text(&a[k])).to_string() } else { String::new() };
        let question = text("question");
        if question.is_empty() {
            return Err(refused("Say what to research (question)."));
        }
        t.research.take();
        let context = text("context");
        return match research(js::cut(&question, 6000).into(), js::cut(&context, 6000).into()).await {
            Ok(notes) => Ok(Said::Text(notes)),
            Err(e) => Err(refused(format!(
                "The research came to nothing: {} Don't try it again: tell the user, and answer what you can from the project, saying what is from memory.",
                e.message
            ))),
        };
    }
    if let Some(own) = own_call(t, name, a).await? {
        return Ok(own);
    }
    if !crate::store::chat_info(&t.chat_id).is_some_and(|c| c.project.is_some()) {
        return Err(refused("This chat isn't part of a project (any more)."));
    }
    if name == "models_list" {
        let list = crate::ai::list_models().await.models;
        // (Only the ones a chat of a project can work with: the others would only be noise to read.)
        let can: Vec<_> = list.iter().filter(|m| m.code == Some(true)).collect();
        let rows: Vec<String> = can
            .iter()
            .map(|m| {
                let at = if m.local {
                    ", on this computer"
                } else if m.place == ModelPlace::Network {
                    ", on another computer of the user's"
                } else {
                    ""
                };
                format!("- {}: {} ({}{at})", m.id, m.name, m.provider)
            })
            .collect();
        let rows = if rows.is_empty() { "No model here can work in a folder.".to_string() } else { rows.join("\n") };
        let more = if list.len() > can.len() {
            format!(
                "\n({} more models are set up that can't work in a folder: not for chat_start.)",
                list.len() - can.len()
            )
        } else {
            String::new()
        };
        return Ok(Said::Text(format!("{rows}{more}")));
    }
    Err(refused(format!("There is no tool {name}.")))
}
