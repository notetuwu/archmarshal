// A turn's course: what fills the context counted again while it works, a mode change followed, its end when
// nothing waits any more, and what's settled when it's over (finish).
use super::super::asking::{ASKERS, MODES, answer, key_of};
use super::super::context::context_of;
use super::state::Turn;
use super::talk::{control, edit, show};
use crate::base::*;
use crate::shared::code::{CodeAllow, StepStatus};
use crate::shared::types::ChatEvent;

/// What fills the context, counted again while the turn works (after a step or an answer, every few seconds at
/// most), so the parts keep up with the total instead of waiting for the turn's end. A harness that doesn't answer
/// while it works isn't asked a third time.
pub fn recount(t: &Rc<Turn>) {
    {
        let s = t.s.borrow();
        let has = t.r.chat.borrow().code.as_ref().is_some_and(|c| c.context.is_some());
        if s.counting || s.misses >= 2 || s.idle || s.closing || s.settled || !has {
            return;
        }
        // (Too soon after the last: once more when the wait is over, so what came last is counted too.)
        let wait = s.counted_at + 2500 - js::now();
        if wait > 0 {
            drop(s);
            let mut s = t.s.borrow_mut();
            if s.again.is_none() {
                let t2 = t.clone();
                s.again = Some(after(wait as u64, move || {
                    t2.s.borrow_mut().again = None;
                    recount(&t2);
                }));
            }
            return;
        }
    }
    {
        let mut s = t.s.borrow_mut();
        s.counting = true;
        s.counted_at = js::now();
    }
    let t = t.clone();
    go(async move {
        let u = control(&t, json!({ "subtype": "get_context_usage" }), 10_000).await;
        t.s.borrow_mut().counting = false;
        let Some(c) = u.as_ref().and_then(context_of) else {
            let mut s = t.s.borrow_mut();
            if !s.settled && !s.idle {
                s.misses += 1;
            }
            return;
        };
        let (settled, idle) = {
            let mut s = t.s.borrow_mut();
            s.misses = 0;
            (s.settled, s.idle)
        };
        // (The turn ended meanwhile: its own count, asked after this one, is the one that stays.)
        let mut chat = t.r.chat.borrow_mut();
        let Some(code) = chat.code.as_mut().filter(|_| !settled && !idle) else { return };
        code.context = Some(c.clone());
        drop(chat);
        t.s.borrow_mut().last_used = c.used;
        (t.r.send)(ChatEvent::Context { context: c });
    });
}

/// The mode changed while the turn works (POST /api/code/mode): kept with the chat, and followed from the next step
/// on where that can be done (between asking, auto and bypass; plan mode and Keep going were set up as the turn
/// started, so those apply from the next message).
pub fn remode(t: &Rc<Turn>, a: CodeAllow) {
    if t.settled() {
        return;
    }
    let plain = |x: CodeAllow| matches!(x, CodeAllow::Ask | CodeAllow::Edits | CodeAllow::All);
    let now = t.allow.get();
    if plain(a) && plain(now) && a != now {
        t.allow.set(a);
        // (Bypass is decided here, for every step it asks about; the other two are the harness's own modes.)
        if a != CodeAllow::All {
            let mode = match a {
                CodeAllow::Edits if t.first => "auto",
                CodeAllow::Edits => "acceptEdits",
                _ => "default",
            };
            let t = t.clone();
            go(async move { control(&t, json!({ "subtype": "set_permission_mode", "mode": mode }), 5000).await });
        }
    }
    let changed = {
        let mut chat = t.r.chat.borrow_mut();
        match chat.code.as_mut().filter(|c| c.allow != CodeAllow::Loop) {
            Some(c) => {
                c.allow = a;
                true
            }
            None => false,
        }
    };
    if changed {
        (t.r.save)();
    }
}

/// The turn is through and nothing waits: the input is closed so the harness ends (and it's ended if it doesn't).
pub fn end(t: &Rc<Turn>) {
    if std::mem::replace(&mut t.s.borrow_mut().closing, true) {
        return;
    }
    if let Some(inbox) = &t.r.inbox {
        inbox.close();
    }
    t.input.end();
    let pid = t.pid;
    t.s.borrow_mut().end_timer = Some(after(10_000, move || proc::kill_tree(pid)));
}

/// Steps that were cut off (by "send now"): they got no result, or one that says the person didn't want it.
pub fn cut_off(t: &Turn) {
    // (A helper in the background works on: only the turn it was started in was cut off.)
    let ids: Vec<String> = {
        let s = t.s.borrow();
        s.steps.iter().filter(|id| !s.away.contains(*id)).cloned().collect()
    };
    for id in ids {
        let cut = edit(t, &id, |s| {
            let on = matches!(s.status, StepStatus::Running | StepStatus::Asking);
            if on {
                s.status = StepStatus::Error;
                s.note = Some("Stopped".into());
            }
            on
        });
        if cut == Some(true) {
            show(t, &id);
        }
    }
}

pub fn finish(t: &Turn, err: Option<Fail>) {
    let (asks, timers, asked, steps) = {
        let mut s = t.s.borrow_mut();
        if s.settled {
            return;
        }
        s.settled = true;
        let timers = [s.end_timer.take(), s.again.take(), s.bg_quiet.take(), s.rate_timer.take()];
        (std::mem::take(&mut s.asks), timers, std::mem::take(&mut s.asked), s.steps.clone())
    };
    crate::claude::forget_plan_usage(); // (The turn used some of the plan: the usage is asked again next time.)
    if let Some(inbox) = &t.r.inbox {
        inbox.close();
    }
    for (_, a) in asks {
        let _ = a.send(None);
    }
    for timer in timers.into_iter().flatten() {
        timer.stop();
    }
    if let Some(forget) = t.forget.borrow_mut().take() {
        forget();
    }
    let chat_id = t.r.chat.borrow().id.clone();
    MODES.with_borrow_mut(|m| {
        if m.get(&chat_id).is_some_and(|(n, _)| *n == t.serial) {
            m.remove(&chat_id);
        }
    });
    ASKERS.with_borrow_mut(|m| {
        if m.get(&chat_id).is_some_and(|(n, _)| *n == t.serial) {
            m.remove(&chat_id);
        }
    });
    if let Some(shown) = &t.shown {
        crate::code::shown::forget(&chat_id, shown);
    }
    t.over.abort("The turn is over.");
    for id in asked {
        answer(&key_of(&chat_id, &id), None);
    }
    // Whatever didn't get its result: stopped, or left behind by a harness that ended early.
    let note = if t.r.signal.aborted() { "Stopped" } else { "Didn't finish" };
    for id in steps {
        let left = edit(t, &id, |s| {
            let on = matches!(s.status, StepStatus::Running | StepStatus::Asking);
            if on {
                s.status = StepStatus::Error;
                s.note = Some(note.into());
            }
            on
        });
        if left == Some(true) {
            show(t, &id);
        }
    }
    if let Some(done) = t.done.borrow_mut().take() {
        let _ = done.send(err.map_or(Ok(()), Err));
    }
}
