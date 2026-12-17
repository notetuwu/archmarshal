// Stub: the functions of server/runs other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// What the person sent while a turn works (inbox.ts).
pub struct Inbox {
    _later: (),
}
impl Inbox {
    pub fn new() -> Rc<Inbox> {
        todo!()
    }
    pub fn queue(&self) -> Vec<Queued> {
        todo!()
    }
    /// Told whenever the queue changes.
    pub fn on_changed(&self, f: Rc<dyn Fn()>) {
        todo!()
    }
    pub fn add(&self, q: Queued) {
        todo!()
    }
    pub fn next(&self) -> Option<Queued> {
        todo!()
    }
    pub fn taken(&self, id: &str) {
        todo!()
    }
    /// The harness takes messages from now on: `hand` gives it one, `back` takes one back, `interrupt` stops the step.
    pub fn open(
        &self,
        hand: Rc<dyn Fn(&Queued) -> bool>,
        back: Rc<dyn Fn(String) -> Soon<bool>>,
        interrupt: Rc<dyn Fn()>,
    ) {
        todo!()
    }
    pub fn close(&self) {
        todo!()
    }
    pub fn interrupt(&self) -> Option<Rc<dyn Fn()>> {
        todo!()
    }
    pub async fn remove(&self, id: &str) -> bool {
        todo!()
    }
    pub async fn edit(&self, id: &str, text: &str) -> Option<Queued> {
        todo!()
    }
}
pub fn projects_changed(chat_id: &str, doing: &str) {
    todo!()
}
pub fn to_page(chat_id: &str, ev: ChatEvent) -> usize {
    todo!()
}
pub fn turn_by_person(chat_id: &str) -> bool {
    todo!()
}
pub fn tell_turn(chat_id: &str, ev: ChatEvent) -> bool {
    todo!()
}
pub fn live_step(chat_id: &str, id: &str) -> Option<CodeStep> {
    todo!()
}
pub fn run_states() -> Vec<ChatRun> {
    todo!()
}
/// What one chat is doing (None: it hasn't run since the server started).
pub fn run_state(chat_id: &str) -> Option<ChatRun> {
    todo!()
}
pub async fn run_done(chat_id: &str, signal: Option<&Signal>) -> String {
    todo!()
}
pub fn last_answer(chat_id: &str) -> String {
    todo!()
}
pub fn queue_run(chat_id: &str, text: &str) -> bool {
    todo!()
}
pub fn stop_run(chat_id: &str) -> bool {
    todo!()
}
/// The events of the turn that runs now, from its start, then live.
pub fn watch_run(chat_id: &str) -> Reply {
    todo!()
}
pub async fn handle_runs(req: &Rc<Req>) -> Handled {
    todo!()
}
/// Starts a turn: the chat's id. Fails with the kind "Busy" when that chat has one running.
pub async fn start_run(req: crate::chat::TurnRequest, waiting: Vec<Queued>) -> Res<String> {
    todo!()
}
pub fn pages_watching() -> usize {
    todo!()
}
/// A request's turn, checked; or why it isn't one.
pub fn turn_of(b: &Value) -> Result<crate::chat::TurnRequest, String> {
    todo!()
}
