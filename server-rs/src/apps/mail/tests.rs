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

// ---- The tools against the made-up mailbox, with a stub of the page in place of Mail: it hears the commands and
// keeps a compose window. (Conversation mode's yes is own's change_confirm.)
use super::mail_app;
use crate::apps::{AskPerson, LiveApp, RunContext, ToolDone};
use crate::google::{FAKE_HERE, Outgoing, ThreadsAsked, fake, list_threads, send_mail};
use crate::mail_desk::{desk_report, desk_state, watch_desk};
use crate::own::Kind;
use crate::shared::mail_desk::{DeskCommand, DeskCompose, DeskOrder};
use crate::shared::protocol::ToolContext;
use std::cell::RefCell;

thread_local! {
    static HEARD: RefCell<Vec<DeskCommand>> = RefCell::default();
    static COMPOSE: RefCell<Option<DeskCompose>> = RefCell::default();
    /// The person typing into the window after the tool read it, just before its change arrives.
    static TYPING: RefCell<Option<Map<String, Value>>> = RefCell::default();
    static ASKED: RefCell<Vec<String>> = RefCell::default();
    static ANSWER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn compose() -> DeskCompose {
    COMPOSE.with_borrow(|c| c.clone().unwrap())
}
fn set(c: &DeskCompose, k: &str, v: &str) -> DeskCompose {
    let mut m = serde_json::to_value(c).unwrap();
    m[k] = json!(v);
    serde_json::from_value(m).unwrap()
}
fn get(c: &DeskCompose, k: &str) -> String {
    serde_json::to_value(c).unwrap()[k].as_str().unwrap_or("").to_string()
}
fn ack(id: i64, more: Value) {
    after(5, move || {
        let mut a = json!({ "id": id, "compose": COMPOSE.with_borrow(Clone::clone) });
        for (k, v) in more.as_object().unwrap() {
            a[k] = v.clone();
        }
        desk_report(&json!({ "ack": a }));
    });
}
fn page(cmd: &DeskCommand) {
    HEARD.with_borrow_mut(|h| h.push(cmd.clone()));
    let id = cmd.id;
    match &cmd.order {
        DeskOrder::Compose { draft, .. } => {
            let d = |k: &str| draft.get(k).map(js::text).unwrap_or_default();
            let kind = if !d("reply").is_empty() {
                "reply"
            } else if !d("forward").is_empty() {
                "forward"
            } else {
                "new"
            };
            let c = json!({ "kind": kind, "account": d("account"), "to": d("to"), "cc": d("cc"), "bcc": "",
                "subject": d("subject"), "body": d("text"), "files": [] });
            COMPOSE.set(Some(serde_json::from_value(c).unwrap()));
            ack(id, json!({ "ok": true }));
        }
        DeskOrder::Fill { set: s, base } => {
            let Some(mut c) = COMPOSE.with_borrow(Clone::clone) else {
                return ack(id, json!({ "ok": false, "error": "No email is being written." }));
            };
            if let Some(t) = TYPING.take() {
                for (k, v) in t {
                    c = set(&c, &k, v.as_str().unwrap());
                }
            }
            let (mut changed, mut kept) = (vec![], vec![]);
            let sv = serde_json::to_value(s).unwrap();
            for f in ["to", "cc", "bcc", "subject", "body"] {
                let Some(v) = sv.get(f).and_then(Value::as_str) else { continue };
                let was = serde_json::to_value(base).unwrap()[f].as_str().unwrap_or("").to_string();
                if was == get(&c, f) {
                    c = set(&c, f, v);
                    changed.push(f.to_string());
                } else {
                    kept.push(f.to_string());
                }
            }
            if let Some(add) = &s.add {
                let body = js::trim(&format!("{}\n\n{add}", c.body)).to_string();
                c = set(&c, "body", &body);
                changed.push("a paragraph added".into());
            }
            COMPOSE.set(Some(c));
            ack(id, json!({ "ok": true, "changed": changed, "kept": kept }));
        }
        DeskOrder::Send { .. } => {
            let Some(c) = COMPOSE.with_borrow(Clone::clone) else {
                return ack(id, json!({ "ok": false, "error": "No email is being written any more." }));
            };
            go(async move {
                let o = Outgoing { to: c.to, cc: Some(c.cc), subject: c.subject, text: c.body, ..Outgoing::default() };
                match send_mail(&c.account, &o).await {
                    Ok(_) => {
                        COMPOSE.set(None);
                        ack(id, json!({ "ok": true }));
                    }
                    Err(e) => ack(id, json!({ "ok": false, "error": e.message })),
                }
            });
        }
        _ => ack(id, json!({ "ok": true })),
    }
}
/// The list Mail shows after a search: what the page would report.
async fn show_list(q: &str) {
    let asked = ThreadsAsked { query: Some(q.into()), max: Some(25), ..ThreadsAsked::default() };
    let got = list_threads(fake::FAKE_ACCOUNT, asked).await.unwrap();
    let items: Vec<Value> = got
        .threads
        .iter()
        .map(|t| json!({ "account": t.account, "id": t.id, "from": t.from, "subject": t.subject, "date": t.date }))
        .collect();
    desk_report(&json!({ "state": { "query": q, "place": "Search", "items": items, "open": null } }));
}
fn ctx(chat: &str, ask: bool) -> RunContext {
    let ask: Option<AskPerson> = ask.then(|| {
        Rc::new(|q: String| {
            ASKED.with_borrow_mut(|a| a.push(q));
            Box::pin(async { Ok(ANSWER.get()) }) as Soon<Res<bool>>
        }) as AskPerson
    });
    RunContext {
        context: ToolContext { chat: chat.into(), ..ToolContext::default() },
        signal: Signal::new(),
        status: Rc::new(|_| {}),
        ask,
    }
}
async fn run(app: &LiveApp, name: &str, args: Value, c: &RunContext) -> Res<ToolDone> {
    let t = app.tools.iter().find(|t| t.name == name).unwrap();
    (t.run)(args.as_object().unwrap().clone(), c.clone()).await
}
fn last() -> DeskCommand {
    HEARD.with_borrow(|h| h.last().cloned().unwrap())
}
fn asked() -> String {
    ASKED.with_borrow(|a| a.last().cloned().unwrap_or_default())
}

#[test]
fn finds_shows_writes_and_asks_before_sending() {
    let _data = crate::store::testing::folder();
    FAKE_HERE.set(true);
    task::run(async {
        let stop = watch_desk(Rc::new(page));
        let mut chat = crate::store::new_chat();
        chat.title = "[TEST] mail tools".into();
        crate::store::write_chat(&chat).unwrap();
        let c = ctx(&chat.id, true);
        let app = mail_app(Kind::Chat);
        assert!(app.tools.iter().all(|t| t.saying.as_ref().is_some_and(|s| s(&Map::new()).len() > 3)));

        // ---- Find and show: Steam, Warframe, this year
        let year = chrono::Datelike::year(&chrono::Local::now());
        let found = run(&app, "mail_search", json!({ "from": "steam", "words": "warframe", "year": year }), &c).await;
        let found = found.unwrap().result.text;
        let search = HEARD.with_borrow(|h| h.iter().find(|c| matches!(c.order, DeskOrder::Search { .. })).cloned());
        let Some(DeskCommand { order: DeskOrder::Search { q }, .. }) = search else { panic!("no search") };
        assert_eq!(q, format!("from:steam warframe after:{year}/01/01 before:{}/01/01", year + 1));
        assert!(found.contains("3 conversations") && re!(r"(?m)^\d\. Steam").find_iter(&found).count() == 3, "{found}");
        assert!(found.contains("1. Steam · 20 Nov") && !found.contains("2025"), "{found}");
        show_list(&q).await;

        // ---- "Open the second one", "the next one", "back to the list"
        let second = run(&app, "mail_open", json!({ "which": "2" }), &c).await.unwrap().result.text;
        let DeskOrder::Open { thread, .. } = last().order else { panic!("not opened") };
        assert_eq!(thread, desk_state().items[1].id);
        assert!(second.contains("Prime Access") && second.contains("(2 of 3)"), "{second}");
        desk_report(
            &json!({ "state": { "open": { "account": fake::FAKE_ACCOUNT, "id": thread, "subject": "Thank you for your Steam purchase!" } } }),
        );
        let next = run(&app, "mail_open", json!({ "which": "next" }), &c).await.unwrap().result.text;
        assert!(next.contains("370 Platinum") && next.contains("(3 of 3)"), "{next}");
        run(&app, "mail_back", json!({}), &c).await.unwrap();
        assert!(matches!(last().order, DeskOrder::List));
        let e = run(&app, "mail_open", json!({ "which": "7" }), &c).await.unwrap_err();
        assert!(e.message.contains("no number 7"), "{}", e.message);

        // ---- Writing: the window opens with the fields, and changes as told
        let body = "Hi Anna,\n\nI'll bring dessert.\n\nYou";
        let args = json!({ "to": "Anna Berger <anna.berger@example.org>", "subject": "Friday", "body": body });
        let opening = run(&app, "mail_write", args, &c).await.unwrap().result.text;
        let DeskOrder::Compose { draft, .. } = last().order else { panic!("no compose") };
        assert_eq!(draft["to"], "Anna Berger <anna.berger@example.org>");
        assert_eq!((draft["subject"].as_str(), draft["account"].as_str()), (Some("Friday"), Some(fake::FAKE_ACCOUNT)));
        assert!(opening.contains("Subject: Friday") && opening.to_lowercase().contains("not sent"), "{opening}");
        let e = run(&app, "mail_write", json!({ "to": "x@example.org" }), &c).await.unwrap_err();
        assert!(e.message.contains("being written already"));
        let filled = run(&app, "mail_fill", json!({ "subject": "Dinner on Friday", "add": "See you at 7." }), &c).await;
        let filled = filled.unwrap().result.text;
        let DeskOrder::Fill { set: s, base } = last().order else { panic!("no fill") };
        assert_eq!(serde_json::to_value(&base).unwrap()["subject"], "Friday");
        assert_eq!(s.add.as_deref(), Some("See you at 7."));
        let now = compose();
        assert!(
            now.subject == "Dinner on Friday"
                && now.body.contains("See you at 7.")
                && filled.contains("Changed: subject")
        );
        // The person types into the subject while the model rewrites it: their words stay.
        TYPING.set(Some(json!({ "subject": "Dinner on Friday!!" }).as_object().unwrap().clone()));
        let clash = run(&app, "mail_fill", json!({ "subject": "Friday dinner" }), &c).await.unwrap().result.text;
        assert!(compose().subject == "Dinner on Friday!!" && clash.contains("Left as the user"), "{clash}");
        // The person adds a line by hand; the model, not having seen it, rewrites the text: their line isn't lost.
        let by_hand = format!("{}\nP.S. Ben will be late.", compose().body);
        COMPOSE.set(Some(set(&compose(), "body", &by_hand)));
        let shorter = json!({ "body": "Hi Anna, I'll bring dessert. See you at 7!" });
        let shorter = run(&app, "mail_fill", shorter, &c).await.unwrap().result.text;
        assert!(compose().body.contains("P.S. Ben will be late") && shorter.contains("Left as the user"));
        assert!(shorter.contains("P.S. Ben"), "{shorter}");
        let again = json!({ "body": "Hi Anna, I'll bring dessert. See you at 7!\nP.S. Ben will be late." });
        let again = run(&app, "mail_fill", again, &c).await.unwrap().result.text;
        assert!(again.starts_with("Changed: body") && compose().body.starts_with("Hi Anna, I'll bring dessert."));
        COMPOSE.set(Some(set(&compose(), "body", "Hi Anna,\n\nI'll bring dessert.\n\nYou\n\nSee you at 7.")));
        run(&app, "mail_read_draft", json!({}), &c).await.unwrap();
        let draft = run(&app, "mail_read_draft", json!({}), &c).await.unwrap().result.text;
        assert!(draft.contains("Subject: Dinner on Friday!!") && draft.contains("I'll bring dessert"), "{draft}");

        // ---- Sending: never without a yes
        ANSWER.set(false);
        let no = run(&app, "mail_send", json!({}), &c).await.unwrap().result.text;
        assert!(asked().starts_with(
            "Send the email to Anna Berger <anna.berger@example.org> with the subject \"Dinner on Friday!!\""
        ));
        let sends = || HEARD.with_borrow(|h| h.iter().filter(|c| matches!(c.order, DeskOrder::Send { .. })).count());
        assert!(fake::sent_log().is_empty() && sends() == 0 && no.contains("said no"), "{no}");
        ANSWER.set(true);
        let yes = run(&app, "mail_send", json!({}), &c).await.unwrap().result.text;
        let log = fake::sent_log();
        assert_eq!(log.len(), 1);
        assert!(
            log[0].subject == "Dinner on Friday!!"
                && log[0].text.contains("See you at 7")
                && yes.starts_with("Sent to")
        );
        let e = run(&app, "mail_send", json!({}), &c).await.unwrap_err();
        assert!(e.message.contains("No email is being written"), "{}", e.message);

        // ---- In conversation mode: asked aloud, sent on the spoken yes
        let talk = mail_app(Kind::Talk);
        let tc = ctx(&chat.id, false);
        show_list("from:anna").await;
        let reply =
            run(&talk, "mail_write", json!({ "kind": "reply", "which": "1", "body": "See you then!" }), &tc).await;
        let DeskOrder::Compose { draft, open } = last().order else { panic!("no reply") };
        assert_eq!(draft["to"], "Anna Berger <anna.berger@example.org>", "{:?}", reply.map(|r| r.result.text));
        assert!(draft["subject"] == "Re: Dinner on Friday?" && draft.get("reply").is_some() && open.is_some());
        let aloud = run(&talk, "mail_send", json!({}), &tc).await.unwrap().result.text;
        assert!(
            aloud.contains("Not done yet") && aloud.contains("Re: Dinner on Friday?") && fake::sent_log().len() == 1
        );
        // The spoken yes: only in a message that came after the question, and then it's sent.
        let own = crate::own::own_app(Kind::Talk, true, None, None);
        let e = run(&own, "change_confirm", json!({ "allow": true }), &tc).await.unwrap_err();
        assert!(e.message.contains("hasn't answered yet") && fake::sent_log().len() == 1, "{}", e.message);
        let mut told = crate::store::read_chat(&chat.id).unwrap_or_else(|| chat.clone());
        told.messages.push(crate::shared::types::ChatMessage {
            role: crate::shared::types::Role::User,
            text: Some("Yes, send it".into()),
            at: crate::base::js::now() + 10,
            ..Default::default()
        });
        crate::store::write_chat(&told).unwrap();
        let sent = run(&own, "change_confirm", json!({ "allow": true }), &tc).await.unwrap().result.text;
        assert!(sent.starts_with("Sent to") && fake::sent_log().len() == 2, "{sent}");

        // ---- Organising: asked too
        show_list("from:figma").await;
        let figma = desk_state().items[0].clone();
        ANSWER.set(false);
        run(&app, "mail_organize", json!({ "action": "archive", "which": "1" }), &c).await.unwrap();
        assert_eq!(asked(), "Archive: \"What's new in Figma: December\" from Figma?");
        assert!(fake::labels_of(&figma.id).contains(&"INBOX".to_string()));
        let n = ASKED.with_borrow(Vec::len);
        let starred =
            run(&app, "mail_organize", json!({ "action": "star", "which": "1" }), &c).await.unwrap().result.text;
        assert!(ASKED.with_borrow(Vec::len) == n && starred.starts_with("Starred: \"What's new in Figma"), "{starred}");
        ANSWER.set(true);
        let archived = run(&app, "mail_organize", json!({ "action": "archive", "which": "1" }), &c).await.unwrap();
        assert!(
            !fake::labels_of(&figma.id).contains(&"INBOX".to_string()) && archived.result.text.contains("Archived")
        );

        // ---- No window: a search still answers; writing becomes a card
        stop();
        let alone = run(&app, "mail_search", json!({ "from": "bahn" }), &c).await.unwrap().result.text;
        assert!(alone.contains("No window has Mail loaded") && alone.contains("Buchungsbestätigung"), "{alone}");
        let card = json!({ "to": "mia.chen@example.com", "subject": "Book club", "body": "I can host." });
        let card = run(&app, "mail_write", card, &c).await.unwrap().result;
        let actions = serde_json::to_value(card.card.as_ref().unwrap()).unwrap()["actions"].clone();
        assert!(actions[0]["do"] == "open" && card.text.contains("NOT been sent"), "{}", card.text);
    });
}
