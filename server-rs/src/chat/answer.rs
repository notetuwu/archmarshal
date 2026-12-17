// The answer while a turn writes it: saving the chat (with what's on disk kept), growing its text, and taking in what
// the person sent meanwhile.
use super::{ChatRef, Flow, Grow, Parts, Say};
use crate::base::*;
use crate::runs::Inbox;
use crate::shared::code::CodeState;
use crate::shared::types::{ChatEvent, ModelMessage, ModelRole, Part, QueuedPart, ToolPart};
use crate::store::{read_chat, write_chat};
use std::cell::RefCell;

/// Saves the chat, the answer's parts put in its message `reply`. (Renamed meanwhile, on the page: the name on disk
/// is kept, not this turn's copy of it. And its loop, which loops/ writes while the turn runs: what's on disk is kept,
/// too.)
pub fn saver(chat: &ChatRef, parts: &Parts, reply: usize) -> Rc<dyn Fn()> {
    let (chat, parts) = (chat.clone(), parts.clone());
    let id = chat.borrow().id.clone();
    let named = RefCell::new(read_chat(&id).map_or_else(|| chat.borrow().title.clone(), |c| c.title));
    Rc::new(move || {
        let disk = read_chat(&id);
        let mut c = chat.borrow_mut();
        if let Some(d) = &disk {
            if !d.title.is_empty() && d.title != *named.borrow() {
                c.title = d.title.clone();
            }
            c.r#loop = d.r#loop.clone();
            c.quiet = (d.quiet == Some(true)).then_some(true);
            // (And its project, when it was put in one meanwhile: own/chats, chat_to_project, may do that to this very
            // chat.)
            if d.project.as_deref().is_some_and(|p| !p.is_empty()) && c.project.as_deref().is_none_or(str::is_empty) {
                c.project = d.project.clone();
                c.place = d.place.clone();
                c.color = d.color;
                if let Some(dc) = &d.code {
                    let mine = c.code.take().unwrap_or_default();
                    c.code = Some(CodeState {
                        session: mine.session.clone().or_else(|| dc.session.clone()),
                        context: dc.context.clone().or(mine.context),
                        fork: dc.fork.clone().or(mine.fork),
                        ..dc.clone()
                    });
                }
            }
        }
        *named.borrow_mut() = c.title.clone();
        c.updated_at = js::now();
        if let Some(m) = c.messages.get_mut(reply) {
            m.parts.get_or_insert_default().clone_from(&parts.borrow());
        }
        let _ = write_chat(&c);
    })
}

/// Text and thinking grow the last part of their kind, or start one after a tool.
pub fn grower(parts: &Parts, send: &Say) -> Grow {
    let (parts, send) = (parts.clone(), send.clone());
    Rc::new(move |flow: Flow, delta: &str| {
        {
            let mut parts = parts.borrow_mut();
            match (flow, parts.last_mut()) {
                (Flow::Text, Some(Part::Text { text })) | (Flow::Thinking, Some(Part::Thinking { text })) => {
                    text.push_str(delta)
                }
                (Flow::Text, _) => parts.push(Part::Text { text: delta.to_string() }),
                (Flow::Thinking, _) => parts.push(Part::Thinking { text: delta.to_string() }),
            }
        }
        let delta = delta.to_string();
        send(match flow {
            Flow::Text => ChatEvent::Text { delta },
            Flow::Thinking => ChatEvent::Thinking { delta },
        });
    })
}

/// What the person sent while this turn works, taken now: it shows in the answer where the model got it, and the
/// model reads it as their next message. False: nothing waited.
pub fn taker(
    chat: &ChatRef,
    parts: &Parts,
    send: &Say,
    save: &Rc<dyn Fn()>,
    inbox: Option<Rc<Inbox>>,
) -> Rc<dyn Fn() -> bool> {
    let (chat, parts, send, save) = (chat.clone(), parts.clone(), send.clone(), save.clone());
    Rc::new(move || {
        let Some(inbox) = &inbox else { return false };
        let mut any = false;
        while let Some(q) = inbox.next() {
            let images = q.images.filter(|i| !i.is_empty());
            parts.borrow_mut().push(Part::Queued(QueuedPart {
                id: q.id.clone(),
                text: q.text.clone(),
                images: images.clone(),
                ..QueuedPart::default()
            }));
            send(ChatEvent::Queued { id: q.id, text: q.text.clone(), images: images.clone() });
            chat.borrow_mut().history.push(ModelMessage {
                role: ModelRole::User,
                content: q.text,
                images,
                ..ModelMessage::default()
            });
            any = true;
        }
        if any {
            save();
        }
        any
    })
}
/// The tool part of that id, changed; a copy of it as it is then, to send.
pub(super) fn change(parts: &Parts, id: &str, f: impl FnOnce(&mut ToolPart)) -> Option<ToolPart> {
    let mut parts = parts.borrow_mut();
    let p = parts.iter_mut().rev().find_map(|p| match p {
        Part::Tool(p) if p.id == id => Some(p),
        _ => None,
    })?;
    f(p);
    Some(p.clone())
}
pub(super) fn tell(send: &Say, p: Option<ToolPart>) {
    if let Some(part) = p {
        send(ChatEvent::Tool { part });
    }
}
