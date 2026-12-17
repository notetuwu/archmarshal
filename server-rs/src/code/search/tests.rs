// Tests of the search: patterns as JavaScript reads them, globs, the matches and how a line is cut, a whole search.
use super::look::{Looker, matches_in};
use super::pattern::*;
use super::*;
use crate::base::task;

fn looker(b: Value) -> Looker {
    let by_line = js::truthy(&b["regex"]);
    Looker { pat: pattern_of(&b).ok().expect("a pattern"), by_line, stop: Default::default() }
}
fn found(b: Value, text: &str) -> Vec<(usize, usize, usize)> {
    matches_in(&looker(b), text, 100).iter().map(|m| (m.line, m.col, m.end_col)).collect()
}

#[test]
fn plain_text_whole_words_and_case() {
    let text = "foo bar\r\nFoo foobar foo();\n";
    assert_eq!(found(json!({"query": "foo"}), text), [(1, 1, 4), (2, 1, 4), (2, 5, 8), (2, 12, 15)]);
    assert_eq!(found(json!({"query": "foo", "matchCase": true}), text), [(1, 1, 4), (2, 5, 8), (2, 12, 15)]);
    assert_eq!(found(json!({"query": "foo", "wholeWord": true}), text), [(1, 1, 4), (2, 1, 4), (2, 12, 15)]);
    assert_eq!(found(json!({"query": "foo()", "wholeWord": true}), "foo();x"), [(1, 1, 6)]);
    assert_eq!(found(json!({"query": "a.b"}), "axb a.b"), [(1, 5, 8)]);
}

#[test]
fn regular_expressions_by_line() {
    assert_eq!(found(json!({"query": "^b$", "regex": true}), "a\r\nb\r\nb c"), [(2, 1, 2)]);
    assert_eq!(found(json!({"query": "x*", "regex": true}), "axx"), [(1, 2, 4)]);
    // Look-around and back-references: JavaScript's own engine.
    assert!(matches!(pattern_of(&json!({"query": "(?<=a)b", "regex": true})), Ok(Pat::Js(_))));
    assert_eq!(found(json!({"query": "(a)\\1", "regex": true}), "xaa"), [(1, 2, 4)]);
    assert!(matches!(pattern_of(&json!({"query": "\\w+", "regex": true})), Ok(Pat::Fast(_))));
    // What the regex crate reads otherwise goes to JavaScript's rules: "\p" is a "p" without the u flag.
    assert_eq!(found(json!({"query": "\\p{L}", "regex": true, "matchCase": true}), "é p{L}"), [(1, 3, 7)]);
    for (q, why) in [("(", "Unterminated group"), ("a)", "Unmatched ')'"), ("[a", "Unterminated character class")] {
        let e = pattern_of(&json!({"query": q, "regex": true})).err().expect("refused");
        assert_eq!((e.status, e.message), (Some(400), format!("That isn't a regular expression: {why}")), "{q}");
    }
}

#[test]
fn lines_are_cut_around_the_match() {
    let line = format!("    {}needle{}", "x".repeat(40), "y".repeat(300));
    let m = &matches_in(&looker(json!({"query": "needle"})), &line, 10)[0];
    assert_eq!((m.col, m.at, m.len, m.cut), (45, 24, 6, Some(true)));
    assert_eq!(js::len(&m.text), 24 + 6 + 160);
    let m = &matches_in(&looker(json!({"query": "b"})), "  ab", 10)[0];
    assert_eq!((m.text.as_str(), m.at, m.cut), ("ab", 1, None));
    assert_eq!(matches_in(&looker(json!({"query": "a"})), "aaaa", 2).len(), 2);
    let long = "a".repeat(20_001);
    assert!(matches_in(&looker(json!({"query": "a"})), &long, 5).is_empty());
}

#[test]
fn globs() {
    let g = globs_of(&json!("*.ts, ./src/a, {x,y}.md, tests")).expect("globs");
    for (p, yes) in [
        ("a/b.ts", true),
        ("src/a/c.js", true),
        ("lib/src/a/c.js", false),
        ("q/y.md", true),
        ("z/tests/q.js", true),
        ("a/b.tsx", false),
    ] {
        assert_eq!(test(&g, p), yes, "{p}");
    }
    assert!(globs_of(&json!("  ")).is_none());
    assert!(globs_of(&json!(3)).is_none());
    let g = globs_of(&json!("src/**/x.rs")).expect("globs");
    assert!(test(&g, "src/x.rs") && test(&g, "a/src/b/c/x.rs"));
}

#[test]
fn a_whole_search() {
    task::run(async {
        let d = tempfile::tempdir().expect("a folder");
        let root = crate::base::files::text(d.path());
        std::fs::create_dir_all(d.path().join("src/node_modules")).expect("dirs");
        std::fs::write(d.path().join("src/a.txt"), "\u{FEFF}one\ntwo one\n").expect("write");
        std::fs::write(d.path().join("src/node_modules/b.txt"), "one").expect("write");
        std::fs::write(d.path().join("b.png"), "one").expect("write");
        std::fs::write(d.path().join("c.txt"), "x\0one").expect("write");
        std::fs::write(d.path().join("d.txt"), "nothing").expect("write");
        let job = Rc::new(Job::default());
        let open = json!([{"root": 0, "path": "d.txt", "text": "one"}]);
        let b = json!({"query": "one", "roots": [root], "open": open});
        let f = run::search(&b, &job).await.ok().expect("found");
        let v = serde_json::to_value(&f).expect("json");
        assert_eq!(v["count"], 3);
        assert_eq!(v["looked"], 3);
        let paths: Vec<&str> = f.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, ["d.txt", "src/a.txt"]);
        assert_eq!(v["files"][1]["matches"][0]["col"], 1);
        assert!(v.get("more").is_none());
        let e = run::search(&json!({"query": "x", "roots": ["nowhere"]}), &job).await.err().expect("refused");
        assert_eq!(e.message, "Say which folder: its full path.");
        let e = run::search(&json!({"query": "x", "roots": []}), &job).await.err().expect("refused");
        assert_eq!(e.message, "Say which folder: its full path.");
        let none = run::search(&json!({"query": "", "roots": []}), &job).await.ok().expect("nothing");
        assert_eq!(serde_json::to_value(&none).expect("json"), json!({"files": [], "count": 0, "looked": 0}));
    });
}
