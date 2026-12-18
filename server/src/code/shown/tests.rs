// What counts as showing a change, without a browser: which files can be seen, the words a change brought, claims that
// are about it and ones that aren't, and when a model is sent back. (The check on the page itself: browser/tests.rs.)
use super::claim::{Claim, beside_the_point};
use super::files::{Sort, sort_of};
use super::words::*;
use super::*;
use crate::base::files;
use crate::base::*;

/// A folder with a page, and files in it.
pub(super) fn folder(files: &[(&str, &str)]) -> (tempfile::TempDir, String) {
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
pub(super) fn edit(s: &Shown, root: &str, file: &str, old: &str, new: &str) {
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
