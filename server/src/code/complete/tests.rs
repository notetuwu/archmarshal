// Tests of suggestions: what's kept of the settings, and an answer made into what goes in at the cursor.
use super::settings::*;
use super::tidy::tidy_text;
use crate::base::*;
use crate::store;

#[test]
fn settings_are_cleaned() {
    let s = clean(&json!({ "on": true, "model": "ollama::q", "delay": 50, "size": "block", "wake": "yes" }));
    assert_eq!((s.on, s.model.as_str(), s.delay, s.size, s.wake), (true, "ollama::q", 100, Size::Block, false));
    let s = clean(&json!({ "delay": "2500.5", "size": "huge", "model": 3 }));
    assert_eq!((s.delay, s.size, s.model.as_str()), (2501, Size::Lines, ""));
    assert_eq!(clean(&json!({})).delay, 400);
    assert_eq!(clean(&json!({ "delay": null })).delay, 100);
    let _d = store::testing::folder();
    assert_eq!(read(), Suggest::default());
    let s = write(&json!({ "on": true, "delay": 9000 })).ok().expect("written");
    assert_eq!((s.on, s.delay), (true, 3000));
    let kept: Value = serde_json::from_str(&std::fs::read_to_string(file()).expect("kept")).expect("json");
    assert_eq!(kept, json!({ "on": true, "model": "", "delay": 3000, "size": "lines", "wake": false }));
}

#[test]
fn answers_are_tidied() {
    let t = |raw: &str, before: &str, after: &str| tidy_text(raw, before, after, 6);
    assert_eq!(t("<think>hm</think>```js\nfoo(1);\n```", "", ""), "foo(1);");
    assert_eq!(t("  let x = 1;", "  let x", ""), " = 1;");
    assert_eq!(t("bar(1))", "foo(", ")"), "bar(1)");
    assert_eq!(t("bar()", "foo(", ")"), "bar()");
    assert_eq!(t("a\n  }", "", "\n  }"), "a");
    assert_eq!(t("\n\n", "", ""), "");
    assert_eq!(t("x<CURSOR>y", "", ""), "xy");
    assert_eq!(t("1\n2\n3\n4\n5\n6\n7\n8", "", ""), "1\n2\n3\n4\n5\n6");
}
