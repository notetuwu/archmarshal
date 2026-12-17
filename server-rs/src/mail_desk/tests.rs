// What a page says is read as the TypeScript read it: fields cut, wrong types left as they were, a command answered.
use super::*;

#[test]
fn reads_what_a_page_says() {
    task::run(async {
        desk_report(&json!({ "state": {
            "query": "from:x", "items": [{ "account": "a@b", "id": 7, "from": "F", "subject": "S", "date": "d", "unread": 1 }],
            "open": { "account": "a@b", "id": "t1" }, "compose": { "kind": "odd", "to": "x", "files": ["f", 2] },
            "view": { "title": "", "text": "T", "items": [{ "id": "i", "label": "L" }] },
        } }));
        let s = desk_state();
        assert_eq!((s.query.as_str(), s.place.as_str()), ("from:x", "Inbox"));
        assert_eq!((s.items[0].id.as_str(), s.items[0].unread), ("7", Some(true)));
        assert_eq!(s.open.as_ref().unwrap().id, "t1");
        let c = s.compose.unwrap();
        assert_eq!((js::json(&c.kind), c.to.as_str(), c.files), ("\"new\"".into(), "x", vec!["f".into(), "2".into()]));
        assert_eq!((s.view.title.as_str(), s.view.text.as_str()), ("Mail", "T"));
        assert!(s.at > 0);
        desk_report(&json!({ "state": { "query": 3, "open": null } }));
        let s = desk_state();
        assert_eq!((s.query.as_str(), s.open.is_none(), s.items.len()), ("from:x", true, 1));

        let stop = watch_desk(Rc::new(|cmd: &DeskCommand| {
            let id = cmd.id;
            after(5, move || desk_report(&json!({ "ack": { "id": id, "ok": true, "compose": null } })));
        }));
        let ack = desk_command(DeskOrder::Report, false, Some(1000)).await.unwrap();
        assert!(ack.ok && desk_state().compose.is_none());
        stop();
        assert!(desk_command(DeskOrder::List, false, Some(100)).await.is_none());
    });
}
