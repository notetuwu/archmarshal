// Reading a conversation into Strata ahead of time, so the first answer doesn't wait for it (POST /api/talk/warm).
//
// Strata keeps one conversation in mind. The first answer of a conversation, and the first after anything else used
// the model, would wait until all of it is read: so while conversation mode is on and nobody needs the model, it's
// read in already (the page asks every few seconds, voice/Talk.tsx). The older part is summed up then, too, so that no
// answer waits for it.
use super::ask::strata_news;
use super::context::{compact_chat, context_use};
use super::offer::offer;
use super::prompt::{Offered, history_for, system_for, talk_level};
use super::{TurnRequest, tool_defs};
use crate::ai::{Ask, find_model};
use crate::base::*;
use crate::shared::projects::RunState;
use crate::shared::types::{ModelMessage, ModelRole};
use crate::store::{new_chat, read_chat, read_settings, write_chat};
use crate::talk::talk_of;
use std::cell::RefCell;

/// What was read last for a conversation: by Strata's own number of the request, so anything asked since shows.
#[derive(Default)]
struct Ahead {
    chat_id: String,
    request: String,
    system: String,
    busy: bool,
    summing: Option<Signal>,
}
thread_local! {
    static AHEAD: RefCell<Ahead> = RefCell::default();
}

/// Reading this very conversation ahead (it counts as the turn's own).
pub fn ahead_is_reading(chat_id: &str) -> bool {
    AHEAD.with_borrow(|a| a.busy && a.chat_id == chat_id)
}
/// (The older part being summed up meanwhile, or not yet: the person goes first.)
pub fn stop_summing() {
    if let Some(s) = AHEAD.with_borrow(|a| a.summing.clone()) {
        s.abort("This operation was aborted");
    }
}
fn request_of(news: Option<&Value>) -> String {
    news.and_then(|n| n.pointer("/requests/0/id")).filter(|v| !v.is_null()).map(js::text).unwrap_or_default()
}
pub async fn ahead_is(chat_id: &str, system: &str) {
    AHEAD.with_borrow_mut(|a| {
        a.chat_id = chat_id.to_string();
        a.system = system.to_string();
    });
    let request = request_of(strata_news(1000).await.as_ref());
    AHEAD.with_borrow_mut(|a| a.request = request);
}

/// Never while any chat works: one that codes with this model would lose its own place between two of its steps.
fn free() -> bool {
    !crate::runs::run_states().iter().any(|r| r.state == RunState::Working || r.state == RunState::Waiting)
}

/// POST /api/talk/warm, with what a turn would be sent with. What it did ("read", "summed" or ""), for the tests.
pub async fn read_ahead(b: &Value) -> Res<String> {
    let talk = talk_of(b);
    let found = find_model(&js::text(b.get("model").unwrap_or(&Value::Null)));
    let id = b.get("chatId").and_then(Value::as_str).unwrap_or("").to_string();
    let (Some(talk), Some(found)) = (talk, found) else { return Ok(String::new()) };
    if found.provider.id != "strata" || AHEAD.with_borrow(|a| a.busy) || !free() {
        return Ok(String::new());
    }
    AHEAD.with_borrow_mut(|a| a.busy = true);
    // (As a `finally`: not busy any more however it ends.)
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            AHEAD.with_borrow_mut(|a| a.busy = false);
        }
    }
    let _done = Done;
    Ok(warm(&id, talk, found).await)
}

async fn warm(id: &str, talk: crate::talk::TalkTurn, found: crate::ai::Found) -> String {
    let now = strata_news(1000).await;
    let chat = (!id.is_empty()).then(|| read_chat(id)).flatten().unwrap_or_else(new_chat);
    // (Not running: it isn't started for this.)
    let live = now.as_ref().and_then(|n| n.get("live")).filter(|l| l.is_object());
    let Some(live) = live else { return String::new() };
    if live.get("state").and_then(Value::as_str) != Some("idle")
        || js::number(live.get("queued").unwrap_or(&Value::Null)) > 0.0
    {
        return String::new();
    }
    let req = TurnRequest { talk: Some(talk.clone()), tools: true, ..TurnRequest::default() };
    let o = offer(&chat, &found, &req).await;
    let tools = tool_defs(&o.tools);
    let using = context_use(&chat, &found.provider, talk.most, None);
    if !id.is_empty() && using.used as f64 > using.budget as f64 * 0.8 && free() {
        let was = chat.history.len();
        let stop = Signal::new();
        AHEAD.with_borrow_mut(|a| a.summing = Some(stop.clone()));
        let chat = Rc::new(RefCell::new(chat));
        let ok = compact_chat(&chat, &found, &stop, Some(2)).await.unwrap_or(false);
        AHEAD.with_borrow_mut(|a| a.summing = None);
        let disk = read_chat(id);
        // (The person spoke meanwhile: theirs stands, and it's summed up another time.)
        let Some(mut disk) = disk.filter(|d| ok && !stop.aborted() && free() && d.history.len() == was) else {
            return String::new();
        };
        let c = chat.borrow();
        disk.summary = c.summary.clone();
        disk.summarized = c.summarized;
        let _ = write_chat(&disk);
        return "summed".into();
    }
    let system = system_for(&chat, Some(&talk), &Offered { apps: &o.apps, usable: &o.usable, kept: &o.kept }, "");
    let listed: Vec<Value> = tools
        .iter()
        .map(|t| json!({ "name": t.name, "description": t.description, "parameters": t.parameters }))
        .collect();
    let key = format!(
        "{}:{}:{}:{}:{}",
        js::len(&system),
        js::len(&js::json(&listed)),
        talk.think == Some(false),
        talk.just == Some(true),
        read_settings().ai.strata_effort
    );
    let same = AHEAD.with_borrow(|a| {
        a.chat_id == id
            && !a.request.is_empty()
            && a.request == request_of(now.as_ref())
            && (a.system.is_empty() || a.system == key)
    });
    if same || !free() {
        return String::new();
    }
    AHEAD.with_borrow_mut(|a| a.chat_id = id.to_string());
    // (It ends where the person's next message begins: Strata goes back to the end of the last message it read, so a
    // made-up message here would cost thousands of tokens again.)
    let mut messages = vec![ModelMessage { role: ModelRole::System, content: system, ..ModelMessage::default() }];
    messages.extend(history_for(&chat));
    let mut ask = Ask::plain(found.provider, &found.model, messages, Signal::timeout(120_000));
    ask.tools = Rc::new(tools);
    ask.most = Some(1);
    ask.no_think = talk.think == Some(false);
    ask.level = talk_level(Some(&talk));
    if crate::ai::ask_model(ask).await.is_err() {
        return String::new();
    }
    ahead_is(id, &key).await;
    "read".into()
}
