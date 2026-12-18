// A recording as it's heard: its sound, its text so far, and the pages listening for it.
use crate::base::*;
use crate::shared::voicetext::join_text;
use std::cell::RefCell;
use std::collections::HashMap;

#[derive(Default)]
pub struct Session {
    pub id: String,
    pub audio: Vec<f32>,
    pub loud: Vec<f64>,
    /// The text that stays, where the tail begins (in samples), and the tail's text as last heard.
    pub settled: String,
    pub from: usize,
    pub tail: String,
    pub language: Option<String>,
    pub language_at: usize,
    /// Where it was cut so far (pauses, in samples), and whether the last cut fell where there was no pause.
    pub cuts: Vec<usize>,
    pub forced: bool,
    pub busy: bool,
    pub began: i64,
    pub again: Option<Timer>,
    pub stopping: bool,
    pub ended: bool,
    pub up_to: usize,
    pub pages: Vec<Out>,
    pub last: String,
    pub at: i64,
    pub timer: Option<Timer>,
    /// Who waits for the pass that's under way to be through.
    pub after: Vec<tokio::sync::oneshot::Sender<()>>,
}
impl Session {
    pub fn length(&self) -> usize {
        self.audio.len()
    }
}
pub type S = Rc<RefCell<Session>>;
thread_local! {
    pub static SESSIONS: RefCell<HashMap<String, S>> = RefCell::new(HashMap::new());
}
pub fn sessions() -> Vec<S> {
    SESSIONS.with_borrow(|m| m.values().cloned().collect())
}
pub fn any_session() -> bool {
    SESSIONS.with_borrow(|m| !m.is_empty())
}

pub fn tell(s: &S, m: &Value) {
    s.borrow_mut().pages.retain(|res| res.event(m));
}
/// What's been heard so far: the settled text and the tail, joined where they meet.
pub fn sofar(s: &Session) -> String {
    join_text(&s.settled, &s.tail, s.forced)
}
pub fn say(s: &S) {
    let now = js::json(&json!([s.borrow().settled, s.borrow().tail]));
    if now == s.borrow().last {
        return;
    }
    s.borrow_mut().last = now;
    let m = { json!({ "text": sofar(&s.borrow()), "settled": s.borrow().settled }) };
    tell(s, &m);
}
/// Those waiting for the pass under way hear that it's through.
pub fn done_waiting(s: &S) {
    for f in std::mem::take(&mut s.borrow_mut().after) {
        let _ = f.send(());
    }
}
