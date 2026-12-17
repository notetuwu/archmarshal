// The rounds of a plain chat's turn (and of a conversation): the model answers, its tool calls run, and the results
// go back to it, until it answers without a call or the rounds run out.
use super::ask::ask_round;
use super::prompt::{LAST_ROUND_NOTE, MAX_ROUNDS, MOST_SCREENS, Offered, sent_of, system_for};
use super::tool_call::run_tool_call;
use super::{Flow, LastAsked, Turn, tool_defs};
use crate::ai::{Answer, ToolDef};
use crate::base::*;
use crate::own::SCREEN_NOTE;
use crate::shared::types::{Chat, ChatEvent, ModelMessage, ModelRole, ToolCall};
use std::cell::RefCell;

thread_local! {
    /// What a model was last asked in a plain chat, for the one small question that follows it (suggest): asked as a
    /// continuation, a model on this computer, which remembers one conversation only, doesn't lose this one.
    static LAST_ASKED: RefCell<Option<LastAsked>> = const { RefCell::new(None) };
}
pub fn last_asked() -> Option<LastAsked> {
    LAST_ASKED.with_borrow(Clone::clone)
}

/// What the model is sent, kept from round to round: only what the history gained is added (a long conversation isn't
/// copied again for every round), unless something earlier in it changed.
#[derive(Default)]
struct Sent {
    msgs: Rc<Vec<ModelMessage>>,
    upto: usize,
    from: usize,
}
impl Sent {
    fn sync(&mut self, chat: &Chat, system: String, fresh: bool) -> Rc<Vec<ModelMessage>> {
        let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(chat.history.len());
        if fresh || self.msgs.is_empty() || from != self.from || chat.history.len() < self.upto {
            let mut v = Vec::with_capacity(chat.history.len() - from + 1);
            v.push(ModelMessage { role: ModelRole::System, content: system, ..ModelMessage::default() });
            v.extend(chat.history[from..].iter().map(sent_of));
            self.msgs = Rc::new(v);
        } else {
            let v = Rc::make_mut(&mut self.msgs);
            if v[0].content != system {
                v[0].content = system;
            }
            v.extend(chat.history[self.upto..].iter().map(sent_of));
        }
        (self.upto, self.from) = (chat.history.len(), from);
        self.msgs.clone()
    }
}

fn screens(chat: &Chat) -> usize {
    chat.history.iter().filter(|m| m.images.is_some() && m.content == SCREEN_NOTE).count()
}

pub async fn run_rounds(t: &Turn) -> Res {
    let mut sent = Sent::default();
    let mut fresh = false;
    let mut defs: Rc<Vec<ToolDef>> = Rc::new(tool_defs(&t.tools.borrow()));
    let mut round = 0;
    while round < MAX_ROUNDS {
        let about = {
            let chat = t.chat.borrow();
            let focus = chat.focus.as_ref().and_then(Option::as_ref);
            match focus.and_then(|f| t.apps.iter().find(|a| a.id == f.app).map(|a| (f, a))) {
                Some((f, picked)) => format!(
                    "\n\nThe user picked \"{}\" in {} to talk about: questions are about that unless they name something else. Use {}'s tools to read it rather than guessing; they know which one is meant.",
                    f.label, picked.name, picked.name
                ),
                None => String::new(),
            }
        };
        // (The last round: no tools, so what it writes is the answer, not one more step that nothing follows.)
        let last = round == MAX_ROUNDS - 1 && !t.tools.borrow().is_empty();
        if last {
            t.tools.borrow_mut().clear();
        }
        if defs.len() != t.tools.borrow().len() {
            defs = Rc::new(tool_defs(&t.tools.borrow()));
        }
        let messages = {
            let chat = t.chat.borrow();
            let o = Offered { apps: &t.apps, usable: &t.usable, kept: &t.kept };
            let mut system = system_for(&chat, t.talk.as_ref(), &o, &about);
            if last {
                system.push_str(LAST_ROUND_NOTE);
            }
            sent.sync(&chat, system, std::mem::take(&mut fresh))
        };
        let mut answer = match ask_round(t, messages.clone(), defs.clone()).await {
            Ok(a) => a,
            Err(e) => {
                // (The picture of the screen was too much for the model: taken out again, or every later message
                // would fail too, and the model says so.)
                let seen = t.chat.borrow().history.last().is_some_and(|m| m.images.is_some() && m.content == SCREEN_NOTE);
                if !t.signal.aborted() && seen {
                    {
                        let mut chat = t.chat.borrow_mut();
                        // (Earlier ones too, seen by another model before.)
                        for m in chat.history.iter_mut().filter(|m| m.images.is_some() && m.content == SCREEN_NOTE) {
                            m.images = None;
                        }
                        if let Some(m) = chat.history.last_mut() {
                            m.content = format!("(The picture of the screen couldn't be read by this model: {}. Tell the user it can't look at pictures here and that another model can; don't guess what's on the screen.)", js::cut(&e.message, 200));
                        }
                    }
                    (t.save)();
                    fresh = true;
                    round += 1;
                    continue;
                }
                if !e.is("NoToolsError") || t.tools.borrow().is_empty() {
                    return Err(e);
                }
                // A model that can't call tools still answers, just without the apps.
                (t.send)(ChatEvent::Notice {
                    text: "This model can't use tools, so it answers without your apps. Pick another model for app questions."
                        .into(),
                });
                t.tools.borrow_mut().clear();
                defs = Rc::default();
                ask_round(t, messages.clone(), defs.clone()).await?
            }
        };
        // (Let go of, so that what's sent next round grows in place.)
        let system = messages[0].content.clone();
        drop(messages);
        // (Calls in the last round, which had no tools, go unheard: the turn ends on what it wrote, or says it stopped.)
        if last && !answer.tool_calls.is_empty() {
            answer = Answer { text: answer.text, tool_calls: vec![] };
            if js::trim(&answer.text).is_empty() {
                let said = "I've used all the steps one answer allows and stopped here. Say \"go on\" and I'll carry on where I left off.";
                (t.grow)(Flow::Text, said);
                answer.text = said.into();
            }
        }
        let calls: Vec<ToolCall> = answer
            .tool_calls
            .iter()
            .map(|c| ToolCall { id: c.id.clone(), name: c.name.clone(), args: c.args.clone() })
            .collect();
        t.chat.borrow_mut().history.push(ModelMessage {
            role: ModelRole::Assistant,
            content: answer.text.clone(),
            tool_calls: (!calls.is_empty()).then_some(calls),
            ..ModelMessage::default()
        });
        // Through, unless the person wrote meanwhile (runs keeps what they send while it works): the answer goes on
        // with that, in the same turn.
        if answer.tool_calls.is_empty() {
            let asked = match &t.talk {
                Some(_) => None,
                None => {
                    // (What it was sent, and its answer: the history's newest entry, which is just that.)
                    let messages = sent.sync(&t.chat.borrow(), system, false);
                    let tools = if t.tools.borrow().is_empty() { Rc::default() } else { defs.clone() };
                    Some(LastAsked { chat_id: t.chat.borrow().id.clone(), model: t.req.model.clone(), messages, tools })
                }
            };
            LAST_ASKED.set(asked);
            if (t.take_queued)() {
                round = 0;
                continue;
            }
            break;
        }

        let mut pictures = None;
        for call in answer.tool_calls {
            if let Some(got) = run_tool_call(t, call).await? {
                pictures = Some(got);
            }
        }
        // (Between two rounds of tools: what the person wrote meanwhile is read with the results.)
        (t.take_queued)();
        // A picture of the screen goes last, as a message of its own (a tool's answer is only text). Old ones say
        // nothing any more, but taking one out makes a model on this computer read everything since again: they go
        // together, once there are a few.
        if let Some(images) = pictures {
            let mut chat = t.chat.borrow_mut();
            if screens(&chat) >= MOST_SCREENS {
                for m in chat.history.iter_mut().filter(|m| m.images.is_some() && m.content == SCREEN_NOTE) {
                    m.images = None;
                    m.content = "(An earlier picture of the user's screen stood here.)".into();
                }
                fresh = true;
            }
            chat.history.push(ModelMessage {
                role: ModelRole::User,
                content: SCREEN_NOTE.into(),
                images: Some(images),
                ..ModelMessage::default()
            });
            drop(chat);
            (t.save)();
        }
        round += 1;
    }
    Ok(())
}
