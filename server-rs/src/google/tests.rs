// Google's side against the made-up mailbox: the MIME of emails as the TypeScript made them (mime_fixture.json, made
// with the same "random" bytes), reading, organising, sending and drafts, and what was pasted as a sign-in ID.
use super::*;
use crate::base::*;

fn fake() -> crate::store::testing::Folder {
    let data = crate::store::testing::folder();
    store::FAKE_HERE.set(true);
    data
}
const ME: &str = fake::FAKE_ACCOUNT;

#[test]
fn emails_come_out_as_they_did() {
    task::run(async {
        let _data = fake();
        let cases: Vec<Value> = serde_json::from_str(include_str!("mime_fixture.json")).unwrap();
        for (i, c) in cases.iter().enumerate() {
            let o: Outgoing = serde_json::from_value(c["o"].clone()).unwrap();
            mime::FIXED.set(Some(1));
            match compose::compose(ME, &o, c["draft"] == true).await {
                Ok((raw, thread)) => {
                    assert_eq!(raw, c["raw"].as_str().unwrap_or("(an error)"), "case {i}");
                    assert_eq!(thread, c["threadId"].as_str().unwrap(), "case {i}");
                }
                Err(e) => assert_eq!(e.message, c["error"].as_str().unwrap_or("(no error)"), "case {i}"),
            }
        }
        mime::FIXED.set(None);
    });
}

#[test]
fn reads_and_organises_the_mailbox() {
    task::run(async {
        let _data = fake();
        assert_eq!(gmail_accounts()[0].email, ME);
        let inbox = list_threads(ME, ThreadsAsked { max: Some(5), ..Default::default() }).await.unwrap();
        assert_eq!(inbox.threads.len(), 5);
        assert_eq!(inbox.next, "5");
        assert_eq!(inbox.threads[0].subject, "Verge Weekly: the year in gadgets");
        let found =
            list_threads(ME, ThreadsAsked { query: Some("dinner".into()), ..Default::default() }).await.unwrap();
        let dinner = &found.threads[0];
        assert_eq!((dinner.count, dinner.from.as_str(), dinner.unread), (3, "Anna Berger, me", true));
        let t = read_thread(ME, &dinner.id, false).await.unwrap();
        assert_eq!(t["messages"].as_array().unwrap().len(), 3);
        assert_eq!(
            t["messages"][0]["text"],
            "Hi! Would you like to come over for dinner on Friday? Around 7. Ben is coming too.\n\nAnna"
        );
        assert_eq!(t["messages"][0]["address"], "anna.berger@example.org");
        move_thread(ME, &dinner.id, "read").await.unwrap();
        move_thread(ME, &dinner.id, "label:Label_2").await.unwrap();
        assert_eq!(fake::labels_of(&dinner.id), ["INBOX", "Label_2", "SENT"]);
        assert_eq!(
            move_thread(ME, &dinner.id, "explode").await.err().unwrap().message,
            "That can't be done to a conversation."
        );
        assert_eq!(read_thread(ME, "x", false).await.err().unwrap().message, "No such conversation.");
        assert_eq!(unread_count(ME).await.unwrap(), 4);
        let labels = list_labels(ME).await.unwrap();
        assert_eq!(labels.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), ["Receipts", "Travel"]);
        let steam = search_mail(ME, "from:steam has:attachment OR subject:invoice", 10).await.unwrap();
        assert_eq!(steam.len(), 0);
        let bought = search_mail(ME, "from:steampowered.com subject:purchase after:2026/01/01", 10).await.unwrap();
        assert_eq!(bought.len(), 4);
        let photos = search_mail(ME, "has:attachment", 10).await.unwrap();
        let f = mail_attachment(ME, &photos.iter().find(|m| m.subject == "Photos from the trip").unwrap().id, 1)
            .await
            .unwrap();
        assert_eq!((f.name.as_str(), f.data.as_slice()), ("lake-2.jpg", &b"(the file lake-2.jpg)"[..]));
        let people = contacts(ME).await.unwrap();
        assert_eq!(people[0].address, "anna.berger@example.org");
    });
}

#[test]
fn sends_and_keeps_drafts() {
    task::run(async {
        let _data = fake();
        let o = Outgoing {
            to: "Mia <mia.chen@example.com>".into(),
            subject: "Grüße".into(),
            text: "Hallo".into(),
            ..Default::default()
        };
        let kept = save_draft(ME, &o).await.unwrap();
        let back = read_draft(ME, kept["messageId"].as_str().unwrap()).await.unwrap();
        assert_eq!(
            (back["to"].as_str(), back["subject"].as_str(), back["text"].as_str()),
            (Some("\"Mia\" <mia.chen@example.com>"), Some("Grüße"), Some("Hallo"))
        );
        let o = Outgoing { draft_id: kept["draftId"].as_str().map(String::from), ..o };
        let sent = send_mail(ME, &o).await.unwrap();
        assert!(sent["id"].as_str().is_some_and(|s| !s.is_empty()));
        let log = fake::sent_log();
        assert_eq!(
            (log[0].to.as_str(), log[0].subject.as_str(), log[0].text.as_str()),
            ("\"Mia\" <mia.chen@example.com>", "Grüße", "Hallo")
        );
        let e = read_draft(ME, kept["messageId"].as_str().unwrap()).await.err().unwrap();
        assert_eq!(e.message, "That draft isn't there any more.");
        let e = send_mail(ME, &Outgoing { subject: "x".into(), ..Default::default() }).await.err().unwrap();
        assert_eq!(e.message, "Who is it for? Add an address.");
    });
}

#[test]
fn reads_what_was_pasted() {
    let id = "123456789012-abcdefghijk.apps.googleusercontent.com";
    let c = parse_client(&json!(format!(" {id} ")), &json!("GOCSPX-abcdefghijkl")).unwrap();
    assert_eq!((c.id.as_str(), c.secret.as_str()), (id, "GOCSPX-abcdefghijkl"));
    let file = json!({ "installed": { "client_id": id, "client_secret": "GOCSPX-abcdefghijkl" } }).to_string();
    assert_eq!(parse_client(&json!(file), &Value::Null).unwrap().id, id);
    let e = |a: Value, b: Value| parse_client(&a, &b).err().unwrap().message;
    assert_eq!(
        e(json!("{\"web\":{}}"), json!("")),
        "That's a \"Web application\" client. Create one of the type \"Desktop app\"."
    );
    assert_eq!(
        e(json!("{"), json!("")),
        "That file's text is incomplete. Paste all of it, or the client ID and secret on their own."
    );
    assert_eq!(
        e(json!("AIzaSyX"), json!("")),
        "That's an API key. Sign-in needs an OAuth client ID and secret (step 4 of the guide)."
    );
    assert_eq!(
        e(json!("abc"), json!("")),
        "The client ID ends in \".apps.googleusercontent.com\". Check what you pasted."
    );
    assert_eq!(e(json!(id), json!("short")), "Paste the client secret too (it usually starts with GOCSPX-).");
    let who = parse::sender("\"Ann Lee\" <ann@x.org>");
    assert_eq!((who.name.as_str(), who.address.as_str()), ("Ann Lee", "ann@x.org"));
    assert_eq!(parse::plain(" a&amp;b\u{200B} "), "a&b");
}

/// What may go into an email of what was formatted, and of another email's layout under a reply, as the TypeScript
/// left it (tame_fixture.json: input, tame, inner): nothing that runs.
#[test]
fn tames_html_as_it_did() {
    let cases: Vec<(String, String, String)> = serde_json::from_str(include_str!("tame_fixture.json")).unwrap();
    for (from, tamed, inside) in cases {
        assert_eq!(mime::tame(&from), tamed, "{from}");
        assert_eq!(mime::inner(&from), inside, "{from}");
    }
}
