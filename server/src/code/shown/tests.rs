// What counts as showing a change, without a browser: which files can be seen, the words a change brought, claims that
// are about it and ones that aren't, and when a model is sent back. (The check on the page itself: browser/tests.rs.)
use super::claim::{Claim, beside_the_point};
use super::files::{Sort, sort_of};
use super::words::*;
use super::*;
use crate::base::files;
use crate::base::*;

/// A folder with a page, and files in it.
fn folder(files: &[(&str, &str)]) -> (tempfile::TempDir, String) {
    let d = tempfile::tempdir().unwrap();
    for (f, text) in [("index.html", "<h1>Welcome</h1>")].iter().chain(files) {
        let at = d.path().join(f);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }
    let root = files::text(d.path());
    (d, root)
}
/// An edit, made and heard of.
fn edit(s: &Shown, root: &str, file: &str, old: &str, new: &str) {
    let at = format!("{root}/{file}");
    let text = std::fs::read_to_string(&at).unwrap().replace(old, new);
    std::fs::write(&at, text).unwrap();
    s.after("Edit", &json!({ "file_path": at, "old_string": old, "new_string": new }), &Value::Null);
}
fn why(s: &Shown, claim: Value) -> String {
    beside_the_point(&Claim::read(&claim), &s.changed()).unwrap_or_default()
}

#[test]
fn files_seen_on_a_page() {
    let (_d, root) = folder(&[]);
    let sort = |f: &str| sort_of(&format!("{root}/{f}"), &root);
    assert_eq!(sort("src/a.css"), Some(Sort::Style));
    assert_eq!(sort("src/App.tsx"), Some(Sort::Markup));
    assert_eq!(sort("src/total.ts"), Some(Sort::Script));
    for f in ["src/a.test.tsx", "tests/a.ts", "server/index.ts", "vite.config.ts", "README.md", "src/main.rs"] {
        assert_eq!(sort(f), None, "{f}");
    }
    let bare = tempfile::tempdir().unwrap();
    let bare = files::text(bare.path());
    assert_eq!(sort_of(&format!("{bare}/lib.js"), &bare), None);
}

#[test]
fn when_the_person_says_not_to() {
    for s in
        ["Make it blue, don't test it", "no need to open the browser", "Rename it without checking", "skip the tests"]
    {
        assert!(not_wanted(s), "{s}");
    }
    for s in [
        "The button doesn't open the page",
        "Make it blue and test it",
        "It should work without a server",
        "Don't change the header",
    ] {
        assert!(!not_wanted(s), "{s}");
    }
}

#[test]
fn words_of_a_change() {
    let l = |s: &str| s.lines().map(String::from).collect::<Vec<_>>();
    let tsx = l(
        "import { Rows } from \"./Rows\";\n<button className=\"rec big\" onClick={() => go(a > b)} title=\"Start now\">\n  {busy ? \"Loading…\" : \"Record\"}\n</button>\n<b>Saved files</b>\nconsole.log(\"Never Seen\");\nif (n > limit) {",
    );
    assert_eq!(seen_words(&tsx, Sort::Markup), ["Start now", "Loading…", "Record", "Saved files"]);
    assert_eq!(kept_names(&tsx, Sort::Markup), ["rec", "big", "Start now", "Loading", "Record", "Saved files"]);
    let css = l(
        ".card:hover, .side-bar {\n  background: url(shot.png) #fffaaa;\n  --gap: 3px;\n}\na:hover { color: red; margin: 0 }",
    );
    assert_eq!(kept_names(&css, Sort::Style), ["card", "side-bar"]);
    assert_eq!(properties(&css), ["background", "--gap", "color", "margin"]);
}

#[test]
fn claims_about_the_change() {
    let tsx = "export const Rec = () => <button className=\"rec\">Record</button>;\n";
    let (_d, root) = folder(&[("src/Rec.tsx", tsx), ("src/a.css", ".rec {\n  color: blue;\n}\n")]);
    let s = watch("claims", &root, "", None);
    edit(&s, &root, "src/Rec.tsx", "Record</button>", "{busy ? \"Loading\" : \"Record\"}</button>");
    // The front page, and what was there before, show nothing.
    assert!(why(&s, json!({ "selector": "h1", "text": "Welcome" })).starts_with("Nothing in the files you changed"));
    assert!(why(&s, json!({ "selector": "body" })).starts_with("Nothing in the files you changed"));
    assert!(why(&s, json!({ "selector": ".rec" })).contains("Confirm something your change brought: “Loading”"));
    assert!(why(&s, json!({})).starts_with("Say what to look for"));
    assert_eq!(why(&s, json!({ "selector": ".rec", "text": "Loading" })), "");
    assert_eq!(why(&s, json!({ "text": "loading" })), "");
    // Only styles: which, and one it changed.
    let s = watch("claims", &root, "", None);
    edit(&s, &root, "src/a.css", "color: blue;", "background-color: #222;");
    assert!(why(&s, json!({ "selector": ".rec" })).contains("with one you changed: background-color"));
    assert!(why(&s, json!({ "selector": ".rec", "style": { "width": "3px" } })).starts_with("You changed styles"));
    assert_eq!(why(&s, json!({ "selector": ".rec", "style": { "backgroundColor": "#222" } })), "");
    assert_eq!(why(&s, json!({ "selector": ".rec", "style": "{\"background\": \"#222\"}" })), "");
    // Something taken out.
    let s = watch("claims", &root, "", None);
    edit(&s, &root, "src/Rec.tsx", "\"Record\"", "\"Start\"");
    assert!(why(&s, json!({ "text": "Record", "gone": true })).contains("(beside:"));
    assert!(
        why(&s, json!({ "text": "Record", "gone": true, "beside": "Welcome" })).contains("another part of the app")
    );
    assert_eq!(why(&s, json!({ "text": "Record", "gone": true, "beside": "Start" })), "");
    forget("claims", &s);
    assert!(shown_of("claims").is_none());
}

#[test]
fn sent_back() {
    task::run(async {
        let (_d, root) = folder(&[("a.css", "a {\n  color: blue;\n}\n"), ("notes.md", "x\n")]);
        let s = watch("back", &root, "", None);
        edit(&s, &root, "notes.md", "x", "y");
        assert_eq!(s.stop(&[], false), None);
        edit(&s, &root, "a.css", "blue", "red");
        assert!(s.pending());
        assert_eq!(s.stop(&[], true), None);
        let said = s.stop(&[], false).unwrap();
        assert!(said.contains("a.css can be seen on a page") && said.contains("\"url\": \"index.html\""), "{said}");
        // Not opened since the change; excuses before a try.
        let say = async |a: Value| confirm(&s, "back", &a).await.unwrap();
        assert!(say(json!({ "selector": "a" })).await.contains("wasn't opened since your last change"));
        assert!(say(json!({ "cannot": "no server" })).await.contains("haven't tried yet"));
        assert!(s.stop(&[], false).unwrap().contains("still isn't confirmed"));
        assert_eq!(s.stop(&[], false), None, "twice at most");
        assert!(s.unproven().unwrap().ends_with("a.css"));
        // Three tries that aren't about the change, then no more.
        s.after("mcp__archmarshal__browser_open", &json!({}), &Value::Null);
        for n in 1..=3 {
            let said = say(json!({ "selector": "h1" })).await;
            assert!(said.starts_with(NOT_YET) && said.contains("the last of 3 tries") == (n == 3), "{said}");
        }
        assert!(!s.pending());
        assert!(say(json!({ "selector": "a" })).await.contains("no more tries"));
        // What it started for it is to be ended, said once.
        let jobs = [("b1".to_string(), "npm run dev".to_string())];
        assert!(s.stop(&jobs, false).unwrap().contains("npm run dev (task b1)"));
        assert_eq!(s.stop(&jobs, false), None);
        // A change taken back is none.
        let s = watch("back", &root, "", None);
        edit(&s, &root, "a.css", "red", "green");
        edit(&s, &root, "a.css", "green", "red");
        assert_eq!((s.stop(&[], false), s.unproven()), (None, None));
        forget("back", &s);
    });
}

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

/// Something new is begun: its first big file waits for the brief, once.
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
}

/// One call a message, message after message: reminded to queue them. Calls of one message count as one.
#[test]
fn calls_one_by_one_are_queued() {
    let (_d, root) = folder(&[]);
    let s = watch("queue", &root, "", None);
    let mut told = 0;
    for _ in 0..8 {
        s.call_begins();
        told += s.call_ended().is_some() as u32;
        std::thread::sleep(std::time::Duration::from_millis(320));
    }
    assert_eq!(told, 1);
    let s = watch("queue", &root, "", None);
    for _ in 0..20 {
        s.call_begins();
        assert_eq!(s.call_ended(), None);
    }
    forget("queue", &s);
}
