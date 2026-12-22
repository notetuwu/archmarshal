// The desktop tools on a real window: one of the test's own (live.ps1), so nothing of the person's is touched. It
// takes the keyboard for a few seconds, so it only runs when asked: UIA_LIVE=1 cargo test uia::live -- --nocapture.
use super::list::Win;
use super::node::Tree;
use super::watch::{End, walk_through};
use super::{act, com, diff, input, list, overlay, plan, point, text};
use crate::base::*;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

pub struct Closes(Child);
impl Drop for Closes {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub fn id(t: &Tree, kind: &str, name: &str) -> u32 {
    let found = t.nodes.iter().find(|n| n.kind == kind && n.name == name);
    found.unwrap_or_else(|| panic!("no {kind} {name} in\n{}", text::render(t, false))).id
}
pub fn chain(win: &Win, tree: &Tree, steps: Value) -> act::Report {
    let from = Instant::now();
    let r = act::chain(win, tree, &plan::parse(Some(&steps)).unwrap(), None).unwrap();
    println!("-- {} ms: {:?} {:?}\n{}", from.elapsed().as_millis(), r.lines, r.failed, diff::render(tree, &r.tree));
    r
}

/// The window of the test's own, closed with what's returned first. One test has it at a time.
pub fn test_window() -> (Closes, Win) {
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/src/uia/live.ps1");
    let window = Closes(
        Command::new("powershell.exe")
            .args(["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", script])
            .creation_flags(0x0800_0000) // no console window
            .spawn()
            .unwrap(),
    );
    let win = (0..50)
        .find_map(|_| {
            std::thread::sleep(Duration::from_millis(200));
            list::find("UIA test window").ok()
        })
        .expect("the test window opens");
    (window, win)
}

#[test]
fn a_real_window_is_read_and_worked() {
    if std::env::var("UIA_LIVE").is_err() {
        return;
    }
    let (_window, win) = test_window();
    let from = Instant::now();
    let tree = com::tree(&win, false).unwrap();
    println!("-- read in {} ms\n{}", from.elapsed().as_millis(), text::render(&tree, true));
    let (first, second) = (id(&tree, "edit", "First"), id(&tree, "edit", "Second"));
    let (tick, add) = (id(&tree, "checkbox", "Night light"), id(&tree, "button", "Add"));

    // Click, type, Tab, type, tick, click: one call, each held against what it should have done.
    let r = chain(
        &win,
        &tree,
        json!([
            { "node": first, "do": "type", "text": "Lämp 1", "then_value": "Lämp 1" },
            { "do": "key", "key": "tab" },
            { "node": second, "do": "type", "text": "two", "then_value": "two" },
            { "node": tick, "do": "toggle" },
            { "node": add, "do": "click" },
        ]),
    );
    assert!(r.all_good(), "{:?}", r.failed);
    assert_eq!(r.tree.find(tick).unwrap().toggle, Some(1));
    assert_eq!(r.tree.find(first).unwrap().value.as_deref(), Some("Lämp 1"));
    assert!(diff::render(&tree, &r.tree).contains("\"Added\""));
    assert!(r.tree.nodes.iter().all(|n| tree.find(n.id).is_none_or(|o| o.sig == n.sig)), "numbers keep their control");

    // A chain ends at the first step that didn't do what it said.
    let tree = r.tree;
    let r = chain(
        &win,
        &tree,
        json!([
            { "node": add, "do": "click", "then_gone": add },
            { "node": second, "do": "set", "text": "never" },
        ]),
    );
    assert!(r.failed.is_some() && r.lines.len() == 1);
    assert_eq!(r.tree.find(second).unwrap().value.as_deref(), Some("two"));
}

/// A person's click in the middle of a control, a moment from now.
fn person_clicks(at: (i32, i32), after: u64) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(after));
        super::aware(|| input::click(at.0, at.1, 1));
    })
}

#[test]
fn a_person_is_walked_through() {
    if std::env::var("UIA_LIVE").is_err() {
        return;
    }
    let _data = crate::store::testing::folder();
    let (_window, win) = test_window();
    let tree = com::tree(&win, false).unwrap();
    let (tick, add) = (id(&tree, "checkbox", "Night light"), id(&tree, "button", "Add"));
    let mid = |n: u32| tree.find(n).unwrap().center();
    overlay::join("test");
    // (Archmarshal's own window may be in front while this runs: the overlay hides then. Another name here.)
    overlay::change(|s| s.look.brand = "Look test".into());
    // Two controls the model knew, and one that's only there once the second was pressed.
    let steps = point::parse(Some(&json!([
        { "node": tick, "text": "Switch Night light on." },
        { "node": add, "text": "Now press Add." },
        { "name": "Added", "text": "Press the new words." },
    ])))
    .unwrap();
    let clicks = [person_clicks(mid(tick), 2500), person_clicks(mid(add), 5000)];
    let w = win.clone();
    let last = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(7500));
        let t = com::tree(&w, false).unwrap();
        let at = t.find(id(&t, "text", "Added")).unwrap().center();
        super::aware(|| input::click(at.0, at.1, 1));
    });
    let from = Instant::now();
    assert_eq!(walk_through(&win, &tree, &steps, None).unwrap(), End::Done);
    println!("walked through in {} ms", from.elapsed().as_millis());
    assert!(from.elapsed() > Duration::from_secs(7), "each step waits for the person");
    clicks.into_iter().for_each(|c| c.join().unwrap());
    last.join().unwrap();
    // Pointing at several, then the answer written out, for as long as the person looking wants.
    let all = point::parse(Some(
        &json!([{ "node": tick, "text": "Warmer colours" }, { "node": add, "text": "Adds it" }, { "node": id(&tree, "edit", "First"), "how": "underline", "text": "A name" }, { "node": id(&tree, "edit", "Second"), "how": "cross", "text": "Not this" }, { "draw": [[[30, 215], [60, 235], [90, 205], [120, 235], [150, 205], [190, 225]]] }]),
    ));
    point::point_out(&win, &tree, &all.unwrap()).unwrap();
    let look = std::env::var("UIA_LOOK").ok().and_then(|v| v.parse().ok()).unwrap_or(300);
    std::thread::sleep(Duration::from_millis(look));
    overlay::unmark();
    overlay::round("test");
    for word in
        "**Night light** is on now. It makes the screen warmer in the evening.\n- Change the hours under `Schedule`"
            .split(' ')
    {
        overlay::write("test", &format!("{word} "));
        std::thread::sleep(Duration::from_millis(40));
    }
    std::thread::sleep(Duration::from_millis(look));
    // The X closes it, for the rest of the turn.
    let x = overlay::close_at().expect("the bubble is shown");
    assert!(!overlay::closed());
    person_clicks(x, 0).join().unwrap();
    std::thread::sleep(Duration::from_millis(300));
    assert!(overlay::closed());
    overlay::leave("test");
}

/// The island and the bubble through a turn, to be looked at: UIA_OVERLAY=1 cargo test uia::live::overlay_look.
#[test]
fn overlay_look() {
    if std::env::var("UIA_OVERLAY").is_err() {
        return;
    }
    let _data = crate::store::testing::folder();
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    let local = tokio::task::LocalSet::new();
    local.block_on(&rt, async {
        overlay::begin("look");
        // (Archmarshal's own window may be in front while this runs: the overlay hides then. Another name here.)
        overlay::change(|s| s.look.brand = "Look test".into());
        tokio::time::sleep(Duration::from_millis(1600)).await;
        overlay::status("look", "Reading a window");
        tokio::time::sleep(Duration::from_millis(1400)).await;
        overlay::round("look");
        for w in "Paint is open. I drew a chessboard with eight rows and eight columns, black and white squares, and a thick border around it. ".repeat(std::env::var("UIA_LONG").map_or(1, |_| 14)).split(' ') {
            overlay::write("look", &format!("{w} "));
            tokio::time::sleep(Duration::from_millis(60)).await;
        }
        tokio::time::sleep(Duration::from_millis(1500)).await;
        overlay::finish("look");
        overlay::talk_said(&json!({ "chatId": "look", "kind": "listening", "words": "Listening", "always": true }));
        tokio::time::sleep(Duration::from_millis(2500)).await;
    });
}
