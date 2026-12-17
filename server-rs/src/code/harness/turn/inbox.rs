// What the person sends while a turn works (runs' inbox): handed to the harness as it comes, taken back while the
// harness hasn't given it to the model yet, or sent now (what the model is at is cut off).
use super::super::asking::{answer, key_of};
use super::life::end;
use super::state::Turn;
use super::talk::{control, pictures, say};
use crate::base::*;
use crate::shared::runs::Queued;

/// What the person sends while it works goes to the harness as it comes.
pub fn open_inbox(t: &Rc<Turn>, inbox: &Rc<crate::runs::Inbox>) {
    let (w1, w2, w3) = (Rc::downgrade(t), Rc::downgrade(t), Rc::downgrade(t));
    inbox.open(
        Rc::new(move |q: &Queued| {
            let Some(t) = w1.upgrade() else { return false };
            if t.s.borrow().closing || t.settled() {
                return false;
            }
            let mut content = pictures(q.images.as_deref());
            content.push(json!({ "type": "text", "text": q.text }));
            say(&t, content, Some(q.clone()));
            true
        }),
        Rc::new(move |id: String| {
            let w = w2.clone();
            Box::pin(async move {
                let Some(t) = w.upgrade() else { return false };
                let uuid = {
                    let s = t.s.borrow();
                    s.untaken
                        .iter()
                        .find(|u| s.sent.get(*u).is_some_and(|q| q.as_ref().is_some_and(|q| q.id == id)))
                        .cloned()
                };
                let Some(uuid) = uuid else { return false };
                let said = control(&t, json!({ "subtype": "cancel_async_message", "message_uuid": uuid }), 5000).await;
                if said.as_ref().is_none_or(|s| s["cancelled"] != Value::Bool(true))
                    || !t.s.borrow().untaken.contains(&uuid)
                {
                    return false;
                }
                t.s.borrow_mut().untaken.retain(|u| *u != uuid);
                // (It was all that kept the run open.)
                if t.nothing_waits() {
                    end(&t);
                }
                true
            })
        }),
        Rc::new(move || {
            // "Send now": what the model is writing or running is cut off (the harness's own interrupt, which leaves
            // its session whole), and it goes on with what waits. A step that was asking is no longer asked.
            let Some(t) = w3.upgrade() else { return };
            let asked = {
                let mut s = t.s.borrow_mut();
                s.interrupted = true;
                s.asked.clone()
            };
            let chat_id = t.r.chat.borrow().id.clone();
            for id in asked {
                answer(&key_of(&chat_id, &id), None);
            }
            go(async move { control(&t, json!({ "subtype": "interrupt" }), 5000).await });
        }),
    );
}
