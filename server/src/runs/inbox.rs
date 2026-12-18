// What the person sent while a turn works, until the model has it (Inbox), shared by runs and the harness.
use crate::base::*;
use crate::shared::runs::Queued;
use std::cell::RefCell;
use std::collections::HashSet;

type Hand = Rc<dyn Fn(&Queued) -> bool>;
type Back = Rc<dyn Fn(String) -> Soon<bool>>;

/// What the person sent while a turn works, until the model has it. A turn that can be handed messages as they come
/// (the harness, which reads them at its next break between two steps) says so with `open`; any other takes them
/// with `next` when it gets to a break of its own.
#[derive(Default)]
pub struct Inbox {
    queue: RefCell<Vec<Queued>>,
    /// Those the harness has been given and hasn't read yet.
    handed: RefCell<HashSet<String>>,
    hand: RefCell<Option<Hand>>,
    back: RefCell<Option<Back>>,
    /// Stops what the model is at, so that it goes on with what waits (only a turn that can: the harness).
    interrupt: RefCell<Option<Rc<dyn Fn()>>>,
    changed: RefCell<Option<Rc<dyn Fn()>>>,
}

impl Inbox {
    pub fn new() -> Rc<Inbox> {
        Rc::new(Inbox::default())
    }
    pub fn queue(&self) -> Vec<Queued> {
        self.queue.borrow().clone()
    }
    /// Told whenever the queue changes.
    pub fn on_changed(&self, f: Rc<dyn Fn()>) {
        self.changed.replace(Some(f));
    }
    pub(super) fn changed(&self) {
        let f = self.changed.borrow().clone();
        if let Some(f) = f {
            f();
        }
    }
    /// Put in the queue without telling anyone (what waited from the turn before).
    pub(super) fn push(&self, q: Queued) {
        self.queue.borrow_mut().push(q);
    }
    fn handed_over(&self, q: &Queued) -> bool {
        let hand = self.hand.borrow().clone();
        hand.is_some_and(|h| h(q))
    }
    pub fn add(&self, q: Queued) {
        self.queue.borrow_mut().push(q.clone());
        if self.handed_over(&q) {
            self.handed.borrow_mut().insert(q.id);
        }
        self.changed();
    }
    /// The first one waiting, taken (for a turn that asks for them itself).
    pub fn next(&self) -> Option<Queued> {
        let q = {
            let handed = self.handed.borrow();
            self.queue.borrow().iter().find(|x| !handed.contains(&x.id)).cloned()
        };
        if let Some(q) = &q {
            self.taken(&q.id);
        }
        q
    }
    /// The model has it.
    pub fn taken(&self, id: &str) {
        self.queue.borrow_mut().retain(|q| q.id != id);
        self.handed.borrow_mut().remove(id);
        self.changed();
    }
    /// The harness is up: it's given what waits, and what comes.
    pub fn open(&self, hand: Hand, back: Back, interrupt: Rc<dyn Fn()>) {
        self.hand.replace(Some(hand.clone()));
        self.back.replace(Some(back));
        self.interrupt.replace(Some(interrupt));
        let waiting = self.queue();
        for q in waiting {
            let given = self.handed.borrow().contains(&q.id);
            if !given && hand(&q) {
                self.handed.borrow_mut().insert(q.id);
            }
        }
    }
    /// The harness is through: what it didn't read waits for the next turn.
    pub fn close(&self) {
        self.hand.take();
        self.back.take();
        self.interrupt.take();
        self.handed.borrow_mut().clear();
    }
    pub fn interrupt(&self) -> Option<Rc<dyn Fn()>> {
        self.interrupt.borrow().clone()
    }
    fn has(&self, id: &str) -> bool {
        self.queue.borrow().iter().any(|q| q.id == id)
    }
    async fn back(&self, id: &str) -> bool {
        let back = self.back.borrow().clone();
        match back {
            Some(b) => b(id.to_string()).await,
            None => false,
        }
    }
    /// Takes one back (false: the model has it already, or is just taking it).
    pub async fn remove(&self, id: &str) -> bool {
        if !self.has(id) {
            return false;
        }
        let handed = self.handed.borrow().contains(id);
        if handed && !self.back(id).await {
            return false;
        }
        if !self.has(id) {
            return false;
        }
        self.handed.borrow_mut().remove(id);
        self.queue.borrow_mut().retain(|q| q.id != id);
        self.changed();
        true
    }
    /// Changes one that still waits; None: too late.
    pub async fn edit(&self, id: &str, text: &str) -> Option<Queued> {
        if !self.has(id) {
            return None;
        }
        if self.handed.borrow().contains(id) {
            if !self.back(id).await || !self.has(id) {
                return None;
            }
            self.handed.borrow_mut().remove(id);
        }
        let q = {
            let mut queue = self.queue.borrow_mut();
            let q = queue.iter_mut().find(|x| x.id == id)?;
            q.text = text.to_string();
            q.clone()
        };
        if self.handed_over(&q) {
            self.handed.borrow_mut().insert(id.to_string());
        }
        self.changed();
        Some(q)
    }
}
