// A walkthrough, step by step: the control of a step is found in the window, outlined, and watched until the person
// did it (clicked it, typed in it, or it changed or went away), then the next one, without the model in between. On one
// thread, in one `heavy` call, like a chain of actions; the stop key, the chat's Stop and the bubble's X end it.
use super::list::{self, Win};
use super::node::{Node, Tree};
use super::overlay::{self, How, Mark};
use super::{com, front, hotkey, read};
use crate::base::*;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::POINT;
use windows::Win32::UI::Accessibility::IUIAutomationElement;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

pub struct Step {
    pub node: u32,
    pub name: String,
    pub text: String,
    pub how: How,
    /// Strokes of the model's own, from the window's top left.
    pub path: Vec<Vec<(f32, f32)>>,
}
#[derive(Debug, PartialEq)]
pub enum End {
    Done,
    Closed,
    Stopped,
    /// It waited long enough (which step, from 1).
    Waited(usize),
    Missing(usize),
}

const FIND: Duration = Duration::from_secs(8);
const WAIT: Duration = Duration::from_secs(300);
/// Typing counts as done once the field has been left alone this long.
const SETTLED: Duration = Duration::from_millis(1500);
const LOOK: Duration = Duration::from_millis(250);

fn ended(sig: &Option<Signal>) -> Option<End> {
    if overlay::closed() {
        Some(End::Closed)
    } else if hotkey::pressed() || sig.as_ref().is_some_and(|s| s.aborted()) {
        Some(End::Stopped)
    } else {
        None
    }
}

/// The control a step means: by its number in the tree the model read, else by its words, the closest first.
pub fn meant<'a>(step: &Step, saved: &Tree, now: &'a Tree) -> Option<&'a Node> {
    if step.node != 0 {
        return now.by_sig(&saved.find(step.node)?.sig);
    }
    let want = step.name.to_lowercase();
    let has = now.nodes.iter().skip(1).filter(|n| n.w > 0 && n.h > 0 && n.name.to_lowercase().contains(&want));
    has.min_by_key(|n| (n.kind == "text", n.name.len()))
}

pub fn walk_through(win: &Win, saved: &Tree, steps: &[Step], sig: Option<Signal>) -> Res<End> {
    super::aware(|| {
        let _com = com::ComGuard::new();
        let _ = front::bring(win);
        for (i, step) in steps.iter().enumerate() {
            let head = if steps.len() > 1 { format!("Step {} of {}", i + 1, steps.len()) } else { String::new() };
            overlay::guide(&head, &step.text, vec![], None);
            if let Some(end) = one(win, saved, step, &head, i + 1, &sig) {
                overlay::unmark();
                return Ok(end);
            }
        }
        overlay::unmark();
        Ok(End::Done)
    })
}

/// The step's control, in the window that was read; one named by its words is looked for in the window in front first,
/// as what the last step opened is often a window of its own.
fn look_for(win: &Win, saved: &Tree, step: &Step) -> Option<(Node, IUIAutomationElement)> {
    let other = list::in_front().filter(|w| step.node == 0 && w.hwnd != win.hwnd);
    other.iter().chain([win]).find_map(|w| {
        let walk = read::walk(w, false).ok()?;
        let id = meant(step, saved, &walk.tree)?.id;
        let at = walk.tree.nodes.iter().position(|n| n.id == id)?;
        Some((walk.tree.nodes[at].clone(), walk.elems[at].clone()))
    })
}

/// One step; None: the person did it.
fn one(win: &Win, saved: &Tree, step: &Step, head: &str, nr: usize, sig: &Option<Signal>) -> Option<End> {
    let from = Instant::now();
    let (node, el) = loop {
        if let Some(end) = ended(sig) {
            return Some(end);
        }
        if let Some(found) = look_for(win, saved, step) {
            break found;
        }
        if from.elapsed() > FIND {
            return Some(End::Missing(nr));
        }
        std::thread::sleep(LOOK);
    };
    let mut at = (node.x, node.y, node.w, node.h);
    let show = |at| overlay::guide(head, &step.text, vec![Mark { at, how: step.how, path: vec![] }], None);
    show(at);
    let typed = matches!(node.kind.as_str(), "edit" | "document" | "spinner");
    let was = read::says(&el, node.password);
    let (mut last, mut changed) = (was.clone(), None::<Instant>);
    let (from, mut looked, mut down) = (Instant::now(), Instant::now(), pressed());
    while from.elapsed() < WAIT {
        std::thread::sleep(Duration::from_millis(20));
        if let Some(end) = ended(sig) {
            return Some(end);
        }
        let now = tapped();
        if now && !down && !typed && inside(at) {
            while pressed() {
                std::thread::sleep(Duration::from_millis(15));
            }
            // (What the click opens needs a moment to be there.)
            std::thread::sleep(LOOK);
            return None;
        }
        down = now;
        if looked.elapsed() < LOOK {
            continue;
        }
        looked = Instant::now();
        let place = place_of(&el)?;
        if place != at {
            at = place;
            show(at);
        }
        let says = read::says(&el, node.password);
        if says != last {
            (last, changed) = (says, Some(Instant::now()));
        }
        // (A switch or a list changed by the keyboard counts at once; a field once it's left alone.)
        if last != was && changed.is_some_and(|t| !typed || t.elapsed() > SETTLED) {
            return None;
        }
    }
    Some(End::Waited(nr))
}

/// Where it is now; None when it's gone or out of sight.
fn place_of(el: &IUIAutomationElement) -> Option<(i32, i32, i32, i32)> {
    unsafe {
        let r = el.CurrentBoundingRectangle().ok()?;
        let hidden = el.CurrentIsOffscreen().ok()?.as_bool();
        (!hidden && r.right > r.left && r.bottom > r.top).then_some((r.left, r.top, r.right - r.left, r.bottom - r.top))
    }
}
/// Pressed now, or since this was last asked: a quick tap can come and go between two looks.
fn tapped() -> bool {
    unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) != 0 }
}
fn pressed() -> bool {
    unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0 }
}
fn inside(at: (i32, i32, i32, i32)) -> bool {
    let mut p = POINT::default();
    let _ = unsafe { GetCursorPos(&mut p) };
    p.x >= at.0 && p.y >= at.1 && p.x < at.0 + at.2 && p.y < at.1 + at.3
}
