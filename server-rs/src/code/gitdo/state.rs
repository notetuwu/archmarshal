// What the Source control tab keeps between requests: the repositories with a doing under way, whether the person runs
// ssh their own way, and the reviews being written.
use crate::base::Signal;
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};

thread_local! {
    /// One doing at a time in a repository: a second click while one runs is told so, not run beside it.
    pub static BUSY: RefCell<HashSet<String>> = RefCell::default();
    /// Whether the person has their own way of running ssh (then theirs is used as it is). None: not asked yet.
    pub static SSH_OWN: Cell<Option<bool>> = const { Cell::new(None) };
    /// The reviews under way, by the page's id: stopping one ends the model's answer.
    pub static REVIEWS: RefCell<HashMap<String, (u64, Signal)>> = RefCell::default();
}

/// The key a repository is kept under in BUSY.
pub fn key(root: &str) -> String {
    if cfg!(windows) { root.to_lowercase() } else { root.to_string() }
}
/// Takes the repository for a doing; false when one is under way already.
pub fn take(root: &str) -> bool {
    BUSY.with_borrow_mut(|b| b.insert(key(root)))
}
/// Lets it go again when it's dropped (whatever happened meanwhile).
pub struct Taken(pub String);
impl Drop for Taken {
    fn drop(&mut self) {
        let k = key(&self.0);
        BUSY.with_borrow_mut(|b| b.remove(&k));
    }
}
