// More turns against the stand-in for Claude Code (tests.rs), without a TypeScript run to compare with: a helper in the
// background, and a session summed up on the way.
use super::tests::{fake, run};
use crate::base::*;

#[test]
fn a_helper_in_the_background_works_until_it_reports() {
    let Some(bin) = fake() else { return };
    let _data = crate::store::testing::folder();
    task::run(async move {
        let got = run(&json!({ "name": "background", "allow": "all" }), &bin).await;
        assert_eq!(got["end"], "ok");
        let of = |v: &Value| v.as_array().unwrap().iter().filter(|p| p["id"] == "t1").cloned().collect::<Vec<_>>();
        let last = of(&got["parts"]);
        assert_eq!(last.len(), 1);
        assert_eq!(last[0]["status"], "done");
        assert_eq!(last[0]["tokens"], 4321);
        assert_eq!(last[0]["output"], "Found 3 tests.");
        // (Shown as done only after the step that came between.)
        let events = got["events"].as_array().unwrap();
        let done =
            |id: &str| events.iter().position(|e| e["part"]["id"] == id && e["part"]["status"] == "done").unwrap();
        assert!(done("t1") > done("t2"));
    });
}

#[test]
fn a_session_summed_up_says_so() {
    let Some(bin) = fake() else { return };
    let _data = crate::store::testing::folder();
    task::run(async move {
        let got = run(&json!({ "name": "compact", "allow": "all" }), &bin).await;
        assert_eq!(got["end"], "ok");
        let parts = got["parts"].as_array().unwrap();
        let kinds: Vec<_> = parts.iter().map(|p| p["type"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["text", "summary", "text"]);
        let text = parts[1]["text"].as_str().unwrap();
        assert!(text.contains("447,000") && text.contains("We were counting."), "{text}");
    });
}
