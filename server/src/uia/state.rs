// What the desktop tools keep between calls, in one place: the last tree each chat read (so a follow-up read is
// only the diff, and actions and expectations point at controls by the numbers of that tree), and the thinking the
// next round should use — Off after a routine step, none after one that failed or surprised (chat/ask.rs takes it
// for the round).
use super::node::Tree;
use crate::shared::types::StrataEffort;
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    static TREES: RefCell<HashMap<String, Tree>> = RefCell::new(HashMap::new());
    static NEXT_EFFORT: RefCell<HashMap<String, StrataEffort>> = RefCell::new(HashMap::new());
}

pub fn save_tree(chat: &str, tree: Tree) {
    TREES.with(|t| {
        t.borrow_mut().insert(chat.to_string(), tree);
    });
}
pub fn last_tree(chat: &str) -> Option<Tree> {
    TREES.with_borrow(|t| t.get(chat).cloned())
}
pub fn set_effort(chat: &str, e: Option<StrataEffort>) {
    NEXT_EFFORT.with_borrow_mut(|all| match e {
        Some(e) => all.insert(chat.to_string(), e),
        None => all.remove(chat),
    });
}
/// The thinking of this chat's next round, once (None: as the settings say).
pub fn take_effort(chat: &str) -> Option<StrataEffort> {
    NEXT_EFFORT.with_borrow_mut(|all| all.remove(chat))
}
