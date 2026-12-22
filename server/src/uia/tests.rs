// The desktop tools' tests: the parts that don't need the person's desktop — the tree as words, the diff, the
// signatures that find a control again, the keys, the actions' parse, the permissions. Walking and clicking need a
// real window (the person's own), so those are checked by hand, on the desktop itself.
use super::diff;
use super::input;
use super::node::{Node, Tree};
use super::perms;
use super::plan;
use super::text;
use crate::base::*;
use crate::store;

fn node(id: u32, kind: &str, name: &str) -> Node {
    Node {
        id,
        depth: 1,
        kind: kind.into(),
        name: name.into(),
        sig: format!("{kind}|{name}||0"),
        enabled: true,
        ..Default::default()
    }
}
fn tree(title: &str, nodes: Vec<Node>) -> Tree {
    Tree { title: title.into(), exe: "app.exe".into(), pid: 7, at: 0, nodes, ..Default::default() }
}

#[test]
fn a_tree_reads_as_words() {
    let mut ok = node(2, "button", "OK");
    ok.toggle = Some(1);
    let mut field = node(3, "edit", "Name");
    field.value = Some("Lamp".into());
    let mut pw = node(4, "edit", "Password");
    pw.password = true;
    pw.value = Some("hunter2".into());
    let mut off = node(5, "checkbox", "Night light");
    off.toggle = Some(0);
    off.enabled = false;
    let t = tree("Settings", vec![node(1, "window", "Settings"), ok, field, pw, off]);
    let words = text::render(&t, false);
    assert!(words.contains("[1] window \"Settings\""), "{words}");
    assert!(words.contains("[2] button \"OK\", on"), "{words}");
    assert!(words.contains("[3] edit \"Name\" = \"Lamp\""), "{words}");
    assert!(words.contains("[5] checkbox \"Night light\", off, disabled"), "{words}");
    assert!(!words.contains("hunter2"), "a password's value is never shown");
}

#[test]
fn a_diff_shows_only_what_changed() {
    let old =
        tree("Settings", vec![node(1, "button", "OK"), node(2, "edit", "Name"), node(9, "checkbox", "Old thing")]);
    let mut name = node(2, "edit", "Name");
    name.value = Some("Lamp".into());
    let new = tree("Settings", vec![node(1, "button", "OK"), name, node(3, "button", "Cancel")]);
    let d = diff::render(&old, &new);
    assert!(d.contains("+ [3] button \"Cancel\""), "{d}");
    assert!(d.contains("~ [2] edit \"Name\": value"), "{d}");
    assert!(d.contains("- [9] checkbox \"Old thing\""), "{d}");
    assert!(!d.contains("+ [1]"), "{d}");
    assert!(d.contains("(1 unchanged"), "{d}");
}

#[test]
fn a_signature_finds_a_control_again() {
    let a = Node { id: 2, kind: "button".into(), name: "OK".into(), sig: "button|OK||0".into(), ..Default::default() };
    let b = Node { id: 3, kind: "button".into(), name: "OK".into(), sig: "button|OK||1".into(), ..Default::default() };
    let t = tree("W", vec![a, b]);
    assert_eq!(t.by_sig("button|OK||1").unwrap().id, 3);
    // (A later read numbers them differently; the signature still finds each, and it's the same window.)
    let later = tree(
        "W",
        vec![
            Node {
                id: 1,
                kind: "text".into(),
                name: "Hello".into(),
                sig: "text|Hello||0".into(),
                ..Default::default()
            },
            Node { id: 2, kind: "button".into(), name: "OK".into(), sig: "button|OK||0".into(), ..Default::default() },
            Node { id: 3, kind: "button".into(), name: "OK".into(), sig: "button|OK||1".into(), ..Default::default() },
        ],
    );
    assert!(later.same_window(&t));
    assert_eq!(later.by_sig("button|OK||0").unwrap().id, 2);
    assert_eq!(later.by_sig("button|OK||1").unwrap().id, 3);
}

#[cfg(windows)]
#[test]
fn keys_are_parsed() {
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    let (mods, key) = input::parse_keys("ctrl+shift+tab").unwrap();
    assert_eq!(mods, vec![VK_CONTROL.0, VK_SHIFT.0]);
    assert_eq!(key, VK_TAB.0);
    let (_, key) = input::parse_keys("escape").unwrap();
    assert_eq!(key, VK_ESCAPE.0);
    assert!(input::parse_keys("escape+enter").is_err());
    assert!(input::parse_keys("ctrl+nope").is_err());
}

#[test]
fn actions_are_checked() {
    let ok = plan::parse(Some(&json!([
        { "node": 2, "do": "click", "then": 3 },
        { "do": "key", "key": "escape" }
    ])))
    .unwrap();
    assert_eq!(ok.len(), 2);
    assert_eq!(ok[0].then, 3);
    assert!(plan::parse(None).is_err());
    assert!(plan::parse(Some(&json!([{"node": 2, "do": "jump"}]))).is_err());
    assert!(plan::parse(Some(&json!([{"do": "click"}]))).is_err());
    assert!(plan::parse(Some(&json!([{"do": "key", "node": 1}]))).is_err());
    assert!(plan::parse(Some(&json!([{"node": 1, "do": "set"}]))).is_err());
}

#[test]
fn numbers_keep_their_control() {
    let old = Tree { last_id: 2, ..tree("W", vec![node(1, "button", "OK"), node(2, "edit", "Name")]) };
    let mut new = tree("W", vec![node(1, "text", "New"), node(2, "button", "OK"), node(3, "edit", "Name")]);
    new.keep_numbers(&old);
    assert_eq!(new.nodes.iter().map(|n| n.id).collect::<Vec<_>>(), vec![3, 1, 2]);
}

#[cfg(windows)]
#[test]
fn the_windows_key_is_refused() {
    assert!(input::parse_keys("win+r").is_err());
}

#[test]
fn a_program_is_allowed_once() {
    let _data = store::testing::folder();
    assert!(!perms::allowed("notepad.exe"));
    perms::grant("Notepad.exe").unwrap();
    assert!(perms::allowed("notepad.exe"));
    assert!(perms::allowed("NOTEPAD.EXE"));
    assert_eq!(perms::allowed_list(), vec!["notepad.exe".to_string()]);
}

#[test]
fn only_pages_and_programs_open() {
    use super::open::{page_of, pick};
    assert_eq!(page_of("example.com/a").unwrap(), "https://example.com/a");
    for bad in ["file:///C:/Windows", "javascript:alert(1)", "shell:startup", "ms-settings://x", "C:\\a.exe"] {
        assert!(page_of(bad).is_err(), "{bad}");
    }
    let menu = [("Obsidian Help".into(), "1".into()), ("Obsidian".into(), "2".into())];
    assert_eq!(pick(&menu, "obsidian").unwrap().1, "2");
    assert!(pick(&menu, "nope").is_err());
}
