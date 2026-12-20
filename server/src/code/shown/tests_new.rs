// Something new that a model makes, without a browser or a model: looked at and reviewed before the turn ends, its
// brief and the list of its parts before its first big file, and the reminder to send calls together.
use super::tests::{edit, folder};
use super::*;
use crate::base::*;

/// Something new that was made: looked at, reviewed, and looked at again after what was changed since.
#[test]
fn something_new_is_looked_at_and_reviewed() {
    task::run(async {
        let (_d, root) = folder(&[]);
        let s = watch("built", &root, "make me an app", None);
        let page = format!("{root}/app.html");
        let text = "<p>line</p>\n".repeat(90);
        std::fs::write(&page, &text).unwrap();
        s.after(
            "Write",
            &json!({ "file_path": page, "content": text }),
            &json!({ "type": "create", "originalFile": null }),
        );
        assert!(s.built() && s.pending());
        assert!(s.stop(&[], false).unwrap().contains("haven't looked at it"));
        assert!(review(&s, "built", &Value::Null, &Signal::new()).await.unwrap().starts_with("Open it first"));
        let picture = |d: &str| crate::shared::types::Picture { kind: "image/png".into(), data: d.into() };
        s.saw(picture("a"));
        assert!(s.stop(&[], false).unwrap().contains("call browser_review"));
        // What's open on its list comes first.
        s.after("TodoWrite", &json!({ "todos": [{ "content": "A search", "status": "pending" }] }), &Value::Null);
        assert!(s.stop(&[], false).unwrap().contains("still open: A search"));
        s.after("TodoWrite", &json!({ "todos": [{ "content": "A search", "status": "completed" }] }), &Value::Null);
        // (Reviewed, as review() notes it: not ready, then ready; then changed again.)
        s.s.borrow_mut().reviews = 1;
        assert!(s.stop(&[], false).unwrap().contains("didn't find it ready"));
        s.s.borrow_mut().ready = true;
        assert!(!s.pending() && s.stop(&[], false).is_none() && s.unproven().is_none());
        edit(&s, &root, "app.html", "<p>line</p>\n<p>line</p>", "<p>first</p>\n<p>line</p>");
        assert!(s.stop(&[], false).unwrap().contains("after the review and haven't looked since"));
        s.saw(picture("b"));
        assert_eq!(s.stop(&[], false), None);
        // Many steps in: told to wrap up, once at each mark.
        assert_eq!(s.wrap_up(), None);
        edit(&s, &root, "app.html", "<p>first</p>", "<p>one</p>");
        s.s.borrow_mut().calls = 140;
        assert!(s.wrap_up().unwrap().contains("Wrap up") && s.wrap_up().is_none());
        // A small new file is a change like another.
        let s = watch("built", &root, "", None);
        std::fs::write(format!("{root}/small.html"), "<b>New words</b>\n").unwrap();
        let small = json!({ "file_path": format!("{root}/small.html"), "content": "<b>New words</b>\n" });
        s.after("Write", &small, &Value::Null);
        assert!(!s.built() && s.stop(&[], false).unwrap().contains("browser_confirm"));
        forget("built", &s);
    });
}

/// Something new is begun: its first big file waits for the brief, once, and for the list of its parts.
#[test]
fn a_brief_comes_before_something_new() {
    let (_d, root) = folder(&[]);
    let found = crate::ai::Found { provider: Default::default(), model: "m".into() };
    let s = watch("brief", &root, "make me an app", Some(found));
    let big = json!({ "file_path": format!("{root}/app.html"), "content": "<p>line</p>\n".repeat(90) });
    let small = json!({ "file_path": format!("{root}/app.html"), "content": "<p>line</p>\n" });
    let there = json!({ "file_path": format!("{root}/index.html"), "content": "<p>line</p>\n".repeat(90) });
    let code = json!({ "file_path": format!("{root}/server.py"), "content": "x = 1\n".repeat(90) });
    for other in [&small, &there, &code] {
        assert_eq!(s.unbriefed("Write", other), None);
    }
    assert!(s.unbriefed("Write", &big).unwrap().contains("build_brief"));
    assert_eq!(s.unbriefed("Write", &big), None);
    forget("brief", &s);
    // (Briefed, and no list of its parts: that comes first, once. With a list it's written.)
    let s = watch(
        "brief",
        &root,
        "make me an app",
        Some(crate::ai::Found { provider: Default::default(), model: "m".into() }),
    );
    s.s.borrow_mut().briefed = true;
    assert!(s.unbriefed("Write", &big).unwrap().contains("TodoWrite"));
    assert_eq!(s.unbriefed("Write", &big), None);
    let s = watch(
        "brief",
        &root,
        "make me an app",
        Some(crate::ai::Found { provider: Default::default(), model: "m".into() }),
    );
    s.s.borrow_mut().briefed = true;
    s.after("TodoWrite", &json!({ "todos": [{ "content": "The base", "status": "pending" }] }), &Value::Null);
    assert_eq!(s.unbriefed("Write", &big), None);
    forget("brief", &s);
}

/// One call a message, message after message: reminded to queue them. Calls of one message count as one.
#[test]
fn calls_one_by_one_are_queued() {
    let (_d, root) = folder(&[]);
    let s = watch("queue", &root, "", None);
    let mut told = 0;
    // (One that's refused never ends: the ones after it are counted all the same.)
    s.call_begins("Write");
    std::thread::sleep(std::time::Duration::from_millis(320));
    for _ in 0..8 {
        s.call_begins("Edit");
        told += s.call_ended().is_some() as u32;
        std::thread::sleep(std::time::Duration::from_millis(320));
    }
    assert_eq!(told, 1);
    let s = watch("queue", &root, "", None);
    for _ in 0..20 {
        s.call_begins("Edit");
        assert_eq!(s.call_ended(), None);
    }
    forget("queue", &s);
}

/// A list written once and never updated through edits: told to keep it honest, twice at most; updating it starts
/// over. (A turn that builds is sent back with its open parts at the end instead.)
#[test]
fn the_list_is_kept_honest() {
    let (_d, root) = folder(&[]);
    let s = watch("ticked", &root, "fix these six bugs", None);
    // (An edit that flips what index.html says, whichever way it says it now.)
    let flip = || {
        let at = format!("{root}/index.html");
        let (from, to) = if std::fs::read_to_string(&at).unwrap().contains("Welcome") {
            ("Welcome", "Hello")
        } else {
            ("Hello", "Welcome")
        };
        edit(&s, &root, "index.html", from, to);
    };
    let todo = |done: bool| json!({ "todos": [{ "content": "Fix one", "status": if done { "completed" } else { "pending" } }] });
    // (No list yet: an edit counts for nothing.)
    flip();
    assert_eq!(s.tick_now(), None);
    s.after("TodoWrite", &todo(false), &Value::Null);
    // (Eight edits from the list: told. Writing the list counts the edits from there.)
    for _ in 0..7 {
        flip();
    }
    assert_eq!(s.tick_now(), None);
    flip();
    let said = s.tick_now().unwrap();
    assert!(said.contains("to-do list") && said.contains("1 on it is still open"), "{said}");
    // (Not again until eight more, and then once more at most.)
    for _ in 0..7 {
        flip();
    }
    assert_eq!(s.tick_now(), None);
    flip();
    assert!(s.tick_now().unwrap().contains("still open"));
    for _ in 0..16 {
        flip();
    }
    assert_eq!(s.tick_now(), None, "not a third time");
    // (Updating it: the open parts are gone, and the edits count from there.)
    s.after("TodoWrite", &todo(true), &Value::Null);
    for _ in 0..20 {
        flip();
    }
    assert_eq!(s.tick_now(), None);
    forget("ticked", &s);
    // (While building: the turn is sent back at its end with what's open; no poke in between.)
    let s = watch("building", &root, "make me an app", None);
    let text = "<p>line</p>\n".repeat(90);
    std::fs::write(format!("{root}/app.html"), &text).unwrap();
    s.after(
        "Write",
        &json!({ "file_path": format!("{root}/app.html"), "content": text }),
        &json!({ "type": "create", "originalFile": null }),
    );
    s.after("TodoWrite", &todo(false), &Value::Null);
    assert!(s.built());
    for _ in 0..16 {
        edit(&s, &root, "app.html", "<p>line</p>", "<p>lined</p>");
    }
    assert_eq!(s.tick_now(), None);
    forget("building", &s);
}
