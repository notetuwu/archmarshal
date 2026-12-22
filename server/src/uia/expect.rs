// What a step says must be true after it (then, then_gone, then_value), held against the window as it is now.
use super::node::Tree;
use super::plan::Act;
use crate::base::*;

fn unknown(id: u32) -> String {
    format!("control {id} isn't in the tree this chat read last, so it can't be checked.")
}

/// What must be true after an action, or why it isn't.
pub fn expect(saved: &Tree, now: &Tree, a: &Act) -> Option<String> {
    if a.then != 0 {
        let Some(old) = saved.find(a.then) else { return Some(unknown(a.then)) };
        match now.by_sig(&old.sig) {
            Some(n) if n.enabled => {}
            Some(_) => return Some(format!("control {} ({}) is there but disabled.", a.then, old.words())),
            None => return Some(format!("control {} ({}) isn't there after the action.", a.then, old.words())),
        }
    }
    if a.then_gone != 0 {
        let Some(old) = saved.find(a.then_gone) else { return Some(unknown(a.then_gone)) };
        if now.by_sig(&old.sig).is_some() {
            return Some(format!("control {} ({}) is still there after the action.", a.then_gone, old.words()));
        }
    }
    if !a.then_value.is_empty() {
        let Some(old) = saved.find(a.node) else { return Some(unknown(a.node)) };
        match now.by_sig(&old.sig).and_then(|n| n.value.as_deref()) {
            Some(v) if v.to_lowercase().contains(&a.then_value.to_lowercase()) => {}
            Some(v) => {
                return Some(format!("control {} says \"{}\", not \"{}\".", a.node, js::cut(&v, 40), a.then_value));
            }
            None => return Some(format!("control {} doesn't say anything after the action.", a.node)),
        }
    }
    None
}
