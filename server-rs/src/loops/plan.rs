// The plan: the ask, written as a checklist of what "done" means (or the goal's own sentences, when that fails).
use super::base::{E, cut_to, split_rx};
use super::model::{ask, attempts, json_in};
use super::state::{doing, save, set};
use super::strata_gate::strata_gate;
use crate::base::{Res, js};
use crate::shared::loops::{ItemState, LoopItem, LoopStatus};
use crate::shared::types::{ModelMessage, ModelRole};
use crate::store::{chat_info, read_chat};
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;

const PLAN: &str = r#"You write down what "done" means for a piece of software work, as a short checklist that a builder works against and a reviewer checks, unattended. Answer with JSON only: {"items": ["…", "…"]}.

Size it to the task: 3 to 5 items for a small, precise change (a button, a fix, one function, one setting); up to 12 only for building an app or for a broad goal. Few weighty items are better than many small ones.

Each item is a RESULT the person sees or gets, concrete enough that the code, the browser or a screenshot can show whether it holds. Say what is seen or what happens ("A Retry button shows under a message that got no answer, and pressing it sends that message again"), not "works well". First the main things the goal asks for; then, only where it matters for this goal, what must not break (bad input, an empty state, a reload) and, for something with a page, how it looks and is used.

Never an item: a step of the work or its process (installing, running a command, committing); what the automatic checks decide anyway (the tests, the type check and the build passing, no errors in the console: these are run after every round and count by themselves); a constraint of the ask said again ("the changes stay in src/", "no new dependencies"); anything the goal doesn't ask for or imply. Each item is one sentence, in the language of the goal."#;

/// An item that is a check or a step of the work, not a result (a model writes them all the same): left off the list.
fn is_process(t: &str) -> bool {
    re!(
        r#"(?i)^[`"“']?(npm|npx|pnpm|yarn|tsc|node|git|cargo|go|pytest|running|run)\b|\b(type ?check|typecheck|tsc|the build|build script|test suite|(unit |existing |all |the )tests?|lint(er|ing)?|npm (run |install|test|ci)\w*)\b[^.]{0,60}\b(pass(es|ing)?|succeeds?|completes?|exits?|clean(ly)?|without errors?|no errors?|green)\b"#
    )
    .is_match(t)
}

/// What the checklist is when the model can't be got to write one: the goal's own sentences.
pub fn plan_from_goal(goal: &str) -> Vec<String> {
    let parts: Vec<String> = split_rx(rx!(r"(?<=[.!?;])\s+|\n+"), goal)
        .into_iter()
        .map(|s| js::trim(&re!(r"^[-*\d.)\s]+").replace(s, "")).to_string())
        .filter(|s| js::len(s) > 12)
        .collect();
    let parts = if parts.len() > 1 { parts } else { vec![js::trim(goal).to_string()] };
    let mut list: Vec<String> = parts.iter().take(8).map(|s| cut_to(s, 300)).collect();
    list.push("It runs without errors, and the project's own tests and build (if it has any) pass.".into());
    list
}

/// What the project is called (the copy's own folder is named after the chat).
pub fn project_name(chat_id: &str) -> String {
    let p = chat_info(chat_id).and_then(|c| c.project.clone()).and_then(|id| crate::projects::read_project(&id));
    p.map_or(String::new(), |p| {
        Path::new(&p.folder)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .filter(|n| !n.is_empty())
            .unwrap_or(p.name)
    })
}
/// The facts of the folder it's built in, with the project's name.
pub fn facts(folder: &str, chat_id: &str) -> String {
    let name = project_name(chat_id);
    crate::sharpen::folder_facts(folder, Some(name.as_str()).filter(|n| !n.is_empty()))
}

/// The items in a model's answer.
fn items_in(said: &Value) -> Vec<String> {
    let raw = if said.is_array() { Some(said) } else { said.get("items") };
    let raw = raw.and_then(Value::as_array).map_or(&[][..], |a| &a[..]);
    raw.iter()
        .map(|x| match x {
            Value::String(s) => cut_to(s, 300),
            _ => x.get("text").filter(|t| js::truthy(t)).map_or(String::new(), |t| cut_to(&js::text(t), 300)),
        })
        .filter(|s| js::len(s) > 3)
        .collect()
}

pub async fn plan(e: &E) -> Res {
    let (goal, model, images) = e.with(|s| (s.l.goal.clone(), s.mine.model.clone(), s.mine.images.clone()));
    let folder = read_chat(&e.chat_id).and_then(|c| c.place).map(|p| p.path).unwrap_or_default();
    let where_ = if folder.is_empty() {
        String::new()
    } else {
        format!("Where it is built:\n{}\n\n", facts(&folder, &e.chat_id))
    };
    let messages = vec![
        ModelMessage { role: ModelRole::System, content: PLAN.into(), ..ModelMessage::default() },
        ModelMessage {
            role: ModelRole::User,
            content: format!("{where_}The goal:\n\n{goal}"),
            images: images.filter(|i| !i.is_empty()),
            ..ModelMessage::default()
        },
    ];
    let (messages, model) = (&messages, model.as_str());
    let texts = attempts(
        e,
        "The model",
        |_| async move {
            strata_gate(e, model).await?;
            set(e, LoopStatus::Planning, None);
            doing(e, "Writing the checklist of what “done” means");
            // (An answer that can't be read is asked for once more; after that the goal's own sentences are the list.)
            for _ in 0..2 {
                let list = items_in(&json_in(&ask(e, model, messages.clone(), 10).await?));
                let results: Vec<String> = list.iter().filter(|t| !is_process(t)).cloned().collect();
                if list.len() >= 2 {
                    let mut chosen = if results.len() >= 2 { results } else { list };
                    chosen.truncate(12);
                    return Ok(chosen);
                }
            }
            Ok(Vec::new())
        },
        |_, _| {},
    )
    .await?;
    let texts = if texts.is_empty() { plan_from_goal(&goal) } else { texts };
    // (What the person put on the list meanwhile stays, after the plan's.)
    e.with(|s| {
        let own: Vec<LoopItem> = s.l.items.iter().filter(|i| i.own == Some(true)).cloned().collect();
        let taken: HashSet<String> = own.iter().map(|i| i.id.clone()).collect();
        let mut k = 0;
        let mut items: Vec<LoopItem> = texts
            .into_iter()
            .map(|text| {
                k += 1;
                while taken.contains(&format!("i{k}")) {
                    k += 1;
                }
                LoopItem { id: format!("i{k}"), text, state: ItemState::Open, ..LoopItem::default() }
            })
            .collect();
        items.extend(own);
        s.l.items = items;
        // (A small task doesn't need many rounds: a few, unless the person said how many.)
        if s.mine.rounds_given != Some(true) && s.l.items.len() <= 5 {
            s.l.max_rounds = s.l.max_rounds.min(4);
        }
    });
    save(e);
    Ok(())
}
