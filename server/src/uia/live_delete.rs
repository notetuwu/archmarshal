// The accident of 2026-12-21 again, on a folder of the test's own: a model that meant to clear a text box pressed Ctrl+A
// and Delete in File Explorer. Nothing may go. On the real desktop, so only when asked (UIA_LIVE=1).
use super::live::{chain, id, test_window};
use super::{com, list};
use crate::base::*;
use std::time::Duration;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};

#[test]
fn files_are_not_deleted_by_a_guess() {
    if std::env::var("UIA_LIVE").is_err() {
        return;
    }
    let _data = crate::store::testing::folder();
    let name = format!("uia-keep-{}", std::process::id());
    let dir = std::env::temp_dir().join(&name);
    std::fs::create_dir_all(&dir).unwrap();
    for f in ["a.txt", "b.txt", "c.txt"] {
        std::fs::write(dir.join(f), f).unwrap();
    }
    std::process::Command::new("explorer.exe").arg(&dir).spawn().unwrap();
    let win = (0..40)
        .find_map(|_| {
            std::thread::sleep(Duration::from_millis(250));
            list::find(&name).ok()
        })
        .expect("Explorer opens the folder");
    std::thread::sleep(Duration::from_millis(1000));
    let tree = com::tree(&win, false).unwrap();
    let file = tree.nodes.iter().find(|n| n.kind == "list item" && n.name.starts_with("a")).expect("its files").id;
    let there = || std::fs::read_dir(&dir).unwrap().count();
    for keys in ["delete", "shift+delete", "ctrl+d"] {
        let steps =
            json!([{ "node": file, "do": "click" }, { "do": "key", "key": "ctrl+a" }, { "do": "key", "key": keys }]);
        let r = chain(&win, &tree, steps);
        assert!(r.failed.as_deref().is_some_and(|f| f.contains("NOT done")), "{keys}: {:?}", r.failed);
        assert_eq!(there(), 3, "{keys}");
    }
    // Its Delete button, when it shows one, is no way round it either.
    if let Some(b) = com::tree(&win, false).unwrap().nodes.iter().find(|n| n.name == "Delete" && n.enabled) {
        let tree = com::tree(&win, false).unwrap();
        let r = chain(&win, &tree, json!([{ "node": b.id, "do": "click" }]));
        assert!(r.failed.is_some_and(|f| f.contains("NOT done")));
        let w = tree.nodes[0].clone();
        let (x, y) = b.center();
        let r = chain(&win, &tree, json!([{ "do": "click", "x": x - w.x, "y": y - w.y }]));
        assert!(r.failed.is_some_and(|f| f.contains("NOT done")), "nor by its place");
    } else {
        println!("(no Delete button shown)");
    }
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(there(), 3);
    let _ = unsafe { PostMessageW(Some(HWND(win.hwnd as *mut _)), WM_CLOSE, WPARAM(0), LPARAM(0)) };
    std::thread::sleep(Duration::from_millis(500));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn text_in_a_field_can_still_be_deleted() {
    if std::env::var("UIA_LIVE").is_err() {
        return;
    }
    let _data = crate::store::testing::folder();
    let (_window, win) = test_window();
    let tree = com::tree(&win, false).unwrap();
    let first = id(&tree, "edit", "First");
    let steps = json!([
        { "node": first, "do": "type", "text": "wrong", "then_value": "wrong" },
        { "do": "key", "key": "backspace" },
    ]);
    let r = chain(&win, &tree, steps);
    assert!(r.all_good(), "{:?}", r.failed);
    assert_eq!(r.tree.find(first).unwrap().value.as_deref(), Some("wron"));
}
