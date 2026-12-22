// One turn of the chat: the model answers, calling the apps' tools as it needs them, and everything streams to the
// page as it happens. The chat is saved after every step, so a turn that's cancelled keeps what it had.
use super::ahead::{ahead_is, stop_summing};
use super::answer::{grower, saver, taker};
use super::begin::open_chat;
use super::context::context_use;
use super::empty::no_last_word;
use super::end::close_turn;
use super::offer::offer;
use super::screen::on_screen;
use super::work::work;
use super::{Say, Turn, TurnRequest};
use crate::ai::find_model;
use crate::base::*;
use crate::place::where_line;
use crate::runs::Inbox;
use crate::shared::types::{ChatEvent, ChatMessage, ModelMessage, ModelRole, Role};
use crate::talk::tasks_now;
use futures_util::FutureExt;
use std::cell::RefCell;
use std::panic::AssertUnwindSafe;

/// One turn. What goes wrong ends it with an error (the caller says it as an "error" event).
pub async fn run_turn(mut req: TurnRequest, send: Say, signal: Signal, inbox: Option<Rc<Inbox>>) -> Res {
    let found = find_model(&req.model)
        .ok_or_else(|| fail!("Pick a model first (Settings → Local models or Online models adds them)."))?;
    let (chat, talk) = open_chat(&mut req, &send)?;
    // (Conversation mode's "Let it think" off: the model is told not to think, and what it thinks is left out.)
    let no_think = talk.as_ref().is_some_and(|t| t.think == Some(false));
    stop_summing();
    let o = offer(&chat, &found, &req).await;
    // What the window shows, for the model (the app in front), and where they are in Archmarshal, for the conductor
    // and a chat with the apps: "which app am I in?". (Said with the person's message, and only when it changed since
    // it was last said: in the instructions, at the very start, every step to another page made a model on this
    // computer read the whole conversation and all the tools' descriptions again, 13 s of it on 2026-12-14.)
    let screen = req.screen.as_ref();
    let placed = if talk.is_some() || (req.tools && req.code.is_none()) {
        where_line(
            screen.and_then(|s| s.where_.as_ref()),
            screen.and_then(|s| s.back.as_ref()),
            req.chat_id.as_deref().unwrap_or(""),
        )
    } else {
        String::new()
    };
    let told = if talk.as_ref().is_some_and(|t| t.just == Some(true)) {
        String::new()
    } else {
        let tasks = if talk.is_some() { tasks_now(&chat) } else { String::new() };
        [placed, on_screen(screen, &o.every_app), tasks]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n")
    };
    let note = if told.is_empty() {
        String::new()
    } else {
        format!("[From Archmarshal, not written by the user. It counts until the next such note.]\n{told}")
    };
    let from = (chat.summarized.unwrap_or(0).max(0) as usize).min(chat.history.len());
    let said_before = chat.history[from..].iter().rev().find_map(|m| m.note.clone().filter(|n| !n.is_empty()));
    let listed =
        o.apps.iter().flat_map(|a| a.tools.iter().filter(|t| !t.hidden && t.listed == Some(true)).cloned()).collect();
    let now = js::now();
    let images = (!req.images.is_empty()).then(|| req.images.clone());
    // (A message from no chat is the loop's own, a round of Keep going: it reads as it is.)
    let text = match &req.from {
        Some(f) if !f.chat_id.is_empty() => format!("Message from {} (chat {}): {}", f.title, f.chat_id, req.text),
        _ => req.text.clone(),
    };
    let mut chat = chat;
    chat.messages.push(ChatMessage {
        role: Role::User,
        text: Some(req.text.clone()),
        images: images.clone(),
        at: now,
        from: req.from.clone(),
        ..ChatMessage::default()
    });
    let note = (!note.is_empty() && Some(&note) != said_before.as_ref()).then_some(note);
    chat.history.push(ModelMessage {
        role: ModelRole::User,
        content: text.clone(),
        images,
        note,
        ..ModelMessage::default()
    });
    chat.messages.push(ChatMessage {
        role: Role::Assistant,
        parts: Some(vec![]),
        model: Some(req.model.clone()),
        at: now,
        writing: Some(true),
        ..ChatMessage::default()
    });
    let reply = chat.messages.len() - 1;
    let chat = Rc::new(RefCell::new(chat));
    let parts: super::Parts = Rc::default();
    let save = saver(&chat, &parts, reply);
    save();
    let grow = grower(&parts, &send);
    let take_queued = taker(&chat, &parts, &send, &save, inbox.clone());
    let t = Turn {
        req,
        chat,
        found,
        signal,
        send,
        save,
        parts,
        grow,
        take_queued,
        talk,
        no_think,
        every_app: o.every_app,
        usable: o.usable,
        kept: o.kept,
        apps: o.apps,
        listed,
        tools: RefCell::new(o.tools),
        failed: RefCell::default(),
    };
    let work = AssertUnwindSafe(work(&t, text, inbox)).catch_unwind();
    // (Stopped: it ends at once, keeping what was written. Code mode's harness stops itself, closing what it ran.)
    let done = if t.req.code.is_some() { Ok(work.await) } else { t.signal.race(work).await };
    // (Here, however it ended: a stopped turn's work is dropped where it stood, and never gets to say it's over.)
    crate::uia::overlay::finish(&t.chat.borrow().id);
    let done = match done {
        Ok(Ok(r)) => r,
        Ok(Err(p)) => {
            let why = p.downcast_ref::<String>().cloned().or_else(|| p.downcast_ref::<&str>().map(|s| s.to_string()));
            eprintln!("[panic] in a turn: {}", why.unwrap_or_default());
            Err(Fail::kind("Panic", "Something went wrong inside Archmarshal."))
        }
        Err(stopped) => Err(stopped),
    };
    let done = done.and_then(|()| no_last_word(&t).map_or(Ok(()), Err));
    // (Why it failed is kept with the answer: a page that reads the chat again would otherwise show it just ending.)
    if let (Err(e), false) = (&done, t.signal.aborted()) {
        if let Some(m) = t.chat.borrow_mut().messages.get_mut(reply) {
            m.error = Some(e.message.clone());
        }
    }
    close_turn(&t, reply);
    done?;
    let id = t.chat.borrow().id.clone();
    if t.talk.is_some() && t.found.provider.id == "strata" {
        ahead_is(&id, "").await;
    }
    // (A turn in code mode: the harness's own count of its context, when it said.)
    let context = if t.req.code.is_some() {
        t.chat.borrow().code.as_ref().and_then(|c| c.context.clone())
    } else {
        Some(context_use(&t.chat.borrow(), &t.found.provider, t.talk.as_ref().and_then(|t| t.most), None))
    };
    (t.send)(ChatEvent::Done { context });
    Ok(())
}
