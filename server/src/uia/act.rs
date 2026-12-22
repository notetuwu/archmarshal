// One call's chain of actions in a window: each finds its control by the number from the last read — matched
// again by signature in the tree as it is now — does it, and when it says what must be true after (then, then_gone,
// then_value) reads the tree again and stops at the first action that didn't work or whose expectation failed, so
// the model finds out at once instead of after three more clicks. All of it runs inside one `heavy` call: the COM
// start, the walks, the mouse and the keys are on one thread, and between actions the chat's stop signal and the
// stop key are checked.
use super::expect::expect;
use super::list::Win;
use super::node::Tree;
use super::plan::Act;
use super::{com, hotkey, input, overlay, read};
use super::{danger, doing};
use crate::base::*;

pub struct Report {
    pub lines: Vec<String>,
    pub failed: Option<String>,
    pub stopped: bool,
    /// The tree as it is after the last action (what the diff is made of).
    pub tree: Tree,
}
impl Report {
    pub fn all_good(&self) -> bool {
        self.failed.is_none() && !self.stopped
    }
}

/// The whole chain, on one thread (one `heavy` call): what was done, what failed and why, and the tree as it is
// after. `saved` is the tree the numbers come from; `sig` is the chat's stop.
pub fn chain(win: &Win, saved: &Tree, plan: &[Act], sig: Option<Signal>) -> Res<Report> {
    // (The speech bubble lets the mouse through meanwhile, once its thread has seen it.)
    overlay::aside(true);
    std::thread::sleep(std::time::Duration::from_millis(50));
    let r = super::aware(|| chain_inner(win, saved, plan, sig));
    overlay::aside(false);
    r
}

fn chain_inner(win: &Win, saved: &Tree, plan: &[Act], sig: Option<Signal>) -> Res<Report> {
    let _guard = com::ComGuard::new();
    let mut walk = read::walk(win, false)?;
    walk.tree.keep_numbers(saved);
    let mut report = Report { lines: vec![], failed: None, stopped: false, tree: walk.tree.clone() };
    for (i, a) in plan.iter().enumerate() {
        if hotkey::pressed() || sig.as_ref().is_some_and(|s| s.aborted()) {
            report.stopped = true;
            break;
        }
        // (What it would really hit is looked at right before it: nothing is deleted that wasn't asked for, danger.rs.)
        let safe = super::front::bring(win).map(|_| danger::of(a, &walk, saved, &win.exe));
        if let (false, Ok(Some(why))) = (a.deletes, &safe) {
            report.failed = Some(format!("step {} was NOT done: {why}. {}", i + 1, danger::NOT_DONE));
            break;
        }
        if a.action == "key" {
            match super::front::bring(win).and_then(|_| input::press(&a.key)) {
                Ok(()) => report.lines.push(format!("{}. pressed {}", i + 1, a.key)),
                Err(e) => {
                    report.failed = Some(format!("step {} didn't work: {}", i + 1, e.message));
                    break;
                }
            }
            if !look(win, saved, a, i, &mut walk, &mut report) {
                break;
            }
            continue;
        }
        if a.at.is_some() || a.action == "draw" {
            // (At a spot of a control, a canvas say, when one is named: its top left is 0, 0, and nothing goes past it.)
            let of = if a.node == 0 {
                walk.tree.nodes.first().ok_or_else(|| fail!("The window shows nothing."))
            } else {
                let old = saved.find(a.node).ok_or_else(|| fail!("control {} isn't in the last read.", a.node))?;
                walk.tree
                    .again(old)
                    .ok_or_else(|| fail!("{} isn't in the window any more; read it again.", old.words()))
            };
            let spot = of.and_then(|n| super::spot::run(win, n, a));
            match spot {
                Ok(s) => report.lines.push(format!("{}. {}", i + 1, s)),
                Err(e) => {
                    report.failed = Some(format!("step {} didn't work: {}", i + 1, e.message));
                    break;
                }
            }
            if !look(win, saved, a, i, &mut walk, &mut report) {
                break;
            }
            continue;
        }
        let Some(old) = saved.find(a.node) else {
            report.failed = Some(format!(
                "step {}: control {} isn't in the tree this chat read last. Read the window again (desktop_read) and use its numbers.",
                i + 1,
                a.node
            ));
            break;
        };
        let Some(now) = walk.tree.again(old) else {
            report.failed = Some(format!(
                "step {}: control {} ({}) isn't in the window any more — it changed. Read it again (desktop_read).",
                i + 1,
                a.node,
                old.words()
            ));
            break;
        };
        if !now.enabled {
            report.failed = Some(format!("step {}: {} is disabled.", i + 1, now.words()));
            break;
        }
        let Some(el) = walk.tree.nodes.iter().position(|n| n.id == now.id).map(|at| &walk.elems[at]) else {
            break;
        };
        let said = match a.action.as_str() {
            "click" => doing::click(win, el, now),
            "type" => doing::type_text(win, el, now, &a.text),
            "toggle" => doing::toggle(el, now),
            "set" => doing::set(el, now, &a.text),
            "double" | "right" => doing::mouse(win, now, a, None),
            "drag" => {
                let over = saved.find(a.to).and_then(|o| walk.tree.by_sig(&o.sig));
                if a.to != 0 && over.is_none() {
                    Err(fail!("control {} isn't in the window any more.", a.to))
                } else {
                    doing::mouse(win, now, a, over)
                }
            }
            "scroll" => doing::scroll(win, now, a.amount),
            _ => Err(fail!("\"{}\" isn't an action.", a.action)),
        };
        match said {
            Ok(s) => report.lines.push(format!("{}. {}", i + 1, s)),
            Err(e) => {
                report.failed = Some(format!("step {} didn't work: {}", i + 1, e.message));
                break;
            }
        }
        if !look(win, saved, a, i, &mut walk, &mut report) {
            break;
        }
    }
    Ok(report)
}

/// Reads the window again after an action, and holds it against what the action was to bring about: false ends the
/// chain, with why in the report.
fn look(win: &Win, saved: &Tree, a: &Act, i: usize, walk: &mut read::Walk, report: &mut Report) -> bool {
    std::thread::sleep(std::time::Duration::from_millis(150));
    match read::walk(win, false) {
        Ok(w) => {
            let before = std::mem::replace(walk, w).tree;
            walk.tree.keep_numbers(&before);
            report.tree = walk.tree.clone();
        }
        Err(e) => {
            let why = format!("step {} was done, but the window couldn't be read after it: {}", i + 1, e.message);
            report.failed = Some(why);
            return false;
        }
    }
    if let Some(why) = expect(saved, &walk.tree, a) {
        report.failed = Some(format!("step {} didn't do what it said: {}", i + 1, why));
        return false;
    }
    true
}
