// A recording from start to end: begun, its sound added as it comes, and its text when it stops (or it's dropped).
use super::files::{QUIET_MS, RATE};
use super::levels::FRAME;
use super::model::{held, idle_soon, ready, start_model, stay};
use super::names::{gather, known_names};
use super::passes::pass;
use super::session::{S, SESSIONS, Session, done_waiting, sessions, sofar};
use super::whole::whole;
use crate::base::*;
use crate::shared::voice_names::correct_names;
use std::cell::RefCell;

pub fn drop_recording(s: &S) {
    {
        let mut x = s.borrow_mut();
        x.ended = true;
        if let Some(t) = x.timer.take() {
            t.stop();
        }
        if let Some(t) = x.again.take() {
            t.stop();
        }
        // (Each page's answer ends with it.)
        x.pages.clear();
    }
    let id = s.borrow().id.clone();
    SESSIONS.with_borrow_mut(|m| m.remove(&id));
    done_waiting(s);
    idle_soon();
}

/// A new recording (one left behind makes way: one person, one microphone).
pub fn new_recording() -> Res<S> {
    for old in sessions() {
        if js::now() - old.borrow().at > 5000 {
            drop_recording(&old);
        }
    }
    let s: S = Rc::new(RefCell::new(Session {
        id: hex::encode(js::random(12)),
        audio: Vec::with_capacity(RATE * 60),
        at: js::now(),
        ..Session::default()
    }));
    let id = s.borrow().id.clone();
    SESSIONS.with_borrow_mut(|m| m.insert(id, s.clone()));
    stay();
    go(gather());
    let weak = Rc::downgrade(&s);
    s.borrow_mut().timer = Some(every(5000, move || {
        if let Some(s) = weak.upgrade() {
            if js::now() - s.borrow().at > QUIET_MS {
                drop_recording(&s);
            }
        }
    }));
    start_model()?;
    Ok(s)
}

/// Raw 16-bit samples added to it, and how loud each whole 20 ms of it is.
pub fn add_audio(s: &S, raw: &[u8]) {
    let mut x = s.borrow_mut();
    x.audio.extend(raw.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0));
    x.at = js::now();
    let mut f = x.loud.len();
    while (f + 1) * FRAME <= x.length() {
        let sum: f64 = x.audio[f * FRAME..(f + 1) * FRAME].iter().map(|v| *v as f64 * *v as f64).sum();
        x.loud.push((sum / FRAME as f64).sqrt());
        f += 1;
    }
}

async fn pass_through(s: &S) {
    if !s.borrow().busy {
        return;
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    s.borrow_mut().after.push(tx);
    let _ = rx.await;
}

/// Stopped: the text of it all, put right, and the recording dropped.
pub async fn finish(s: &S) -> Value {
    s.borrow_mut().stopping = true;
    // The pass under way is let finish; then what's left of the tail is heard once more, as a whole.
    pass_through(s).await;
    if !s.borrow().ended && !ready() && s.borrow().length() as f64 > RATE as f64 * 0.3 {
        // (Stopped before the model was there, the first time: waited for, since there's no text at all yet.)
        while !(ready() || s.borrow().ended || !held()) {
            sleep(100).await;
        }
        // (Being ready set a pass going for every recording: that one is waited for.)
        pass_through(s).await;
    }
    // The text is the whole of it heard at once: the model writes each sentence's capitals and punctuation knowing
    // what came before and after, which the pieces heard while it was spoken couldn't.
    let mut text: Option<String> = None;
    if !s.borrow().ended && ready() {
        text = whole(s).await.ok().flatten();
    }
    // (That failed: the pieces as heard, with what's left of the tail heard once more.)
    if text.is_none() && !s.borrow().ended && ready() {
        let (length, from, up_to) = { (s.borrow().length(), s.borrow().from, s.borrow().up_to) };
        if (length - from) as f64 > RATE as f64 * 0.2 && up_to < length {
            pass(s).await;
        } else if (length - from) as f64 <= RATE as f64 * 0.2 {
            s.borrow_mut().tail = String::new();
        }
    }
    let text = text.unwrap_or_else(|| sofar(&s.borrow()));
    let text = correct_names(&text, &known_names());
    drop_recording(s);
    let de = s.borrow().language.as_deref() == Some("german");
    json!({ "text": text, "language": if de { "de" } else { "en" } })
}
