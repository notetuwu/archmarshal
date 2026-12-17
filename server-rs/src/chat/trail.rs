// The trail of one round of asking: the loading step of a model on another computer, and what Strata is at.

use crate::ai::Found;
use crate::base::*;
use crate::chat::{Parts, Say};
use crate::shared::types::{ChatEvent, Part, ToolPart, ToolStatus};
use std::cell::{Cell, RefCell};
/// The trail of one round: the loading step, and what Strata is at.
pub struct Trail {
    pub found: Found,
    pub signal: Signal,
    pub send: Say,
    pub save: Rc<dyn Fn()>,
    pub parts: Parts,
    pub since: i64,
    pub quiet: Cell<bool>,
    pub said: RefCell<String>,
    pub loading: RefCell<Option<String>>,
    pub timer: RefCell<Option<Timer>>,
    pub watch: RefCell<Option<tokio::task::AbortHandle>>,
    pub ok: Cell<bool>,
}
impl Trail {
    pub fn tell(&self, doing: &str) {
        if *self.said.borrow() != doing {
            *self.said.borrow_mut() = doing.to_string();
            (self.send)(ChatEvent::Rate { tok_s: 0.0, doing: Some(doing.to_string()), slow: None });
        }
    }
    fn hush(&self) {
        if let Some(t) = self.timer.take() {
            t.stop();
        }
        if !self.quiet.get() {
            self.quiet.set(true);
            if let Some(w) = self.watch.take() {
                w.abort();
            }
            self.tell("");
        }
    }
    /// The loading step, changed; it's sent as it is then.
    fn step(&self, change: impl FnOnce(&mut ToolPart)) -> Option<ToolPart> {
        let id = self.loading.borrow().clone()?;
        // (Not borrowed when a panic dropped it part way: it then says nothing.)
        let mut parts = self.parts.try_borrow_mut().ok()?;
        let p = parts.iter_mut().find_map(|p| match p {
            Part::Tool(p) if p.id == id => Some(p),
            _ => None,
        })?;
        if p.status != ToolStatus::Running {
            return None;
        }
        change(p);
        Some(p.clone())
    }
    pub fn loaded(&self) {
        self.hush();
        let (name, since) = (self.found.provider.name.clone(), self.since);
        let done = self.step(|p| {
            p.status = ToolStatus::Done;
            p.label = format!("Loaded the model on {name} ({} s)", ((js::now() - since) as f64 / 1000.0).round());
        });
        if let Some(p) = done {
            (self.send)(ChatEvent::Tool { part: p });
            (self.save)();
        }
    }
}
// (Stopped or failed while it loaded: the step says it didn't finish. As a `finally`: it runs when the round is
// dropped, too.)
impl Drop for Trail {
    fn drop(&mut self) {
        self.hush();
        if self.ok.get() {
            self.loaded();
            return;
        }
        let (stopped, name) = (self.signal.aborted(), self.found.provider.name.clone());
        let failed = self.step(|p| {
            p.status = ToolStatus::Error;
            p.note = Some(if stopped { "Stopped".into() } else { format!("{name} didn't answer") });
        });
        if let Some(p) = failed {
            (self.send)(ChatEvent::Tool { part: p });
        }
    }
}
