// Mail's tools (tests/mail-tools.test.ts): what's described becomes Gmail's search.
use super::mail_query;
use crate::base::*;

fn q(v: Value) -> String {
    mail_query(v.as_object().unwrap())
}

#[test]
fn describes_the_search() {
    assert_eq!(
        q(json!({ "from": "steam", "words": "warframe", "year": 2026 })),
        "from:steam warframe after:2026/01/01 before:2027/01/01"
    );
    assert_eq!(
        q(json!({ "from": "Anna Berger", "has_attachment": true, "unread": "true" })),
        "from:\"Anna Berger\" has:attachment is:unread"
    );
    assert_eq!(
        q(json!({ "subject": "invoice december", "after": "2026-12-01", "before": "2026-12-31", "place": "anywhere" })),
        "subject:(invoice december) after:2026/12/01 before:2026/12/31 in:anywhere"
    );
    assert_eq!(q(json!({ "newer_than": "3M", "query": "filename:pdf" })), "newer_than:3m filename:pdf");
    assert_eq!(q(json!({ "year": "soon", "newer_than": "lots" })), "");
}
