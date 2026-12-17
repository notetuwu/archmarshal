// The chats' group of Archmarshal's own tools, with their asking, without a page: the functions are called with what
// a model might send, and the person's answer is a stub. (tests/own-chats.test.ts; its part with a real model, run
// there only with OWN_TEST_MODEL, isn't ported: tests here never start a turn.)
use crate::base::*;
use crate::own::Kind;
use crate::own::testing::{Asked, call, ctx, refusal, seed_project};
use crate::own::tools::own_tools;
use crate::shared::types::Chat;
use crate::store::{read_chat, write_chat};

/// A chat with these fields over a new one's.
fn chat(title: &str, more: Value) -> Chat {
    let c = crate::store::new_chat();
    let mut v = serde_json::to_value(&c).unwrap();
    v["title"] = json!(title);
    for (k, x) in more.as_object().cloned().unwrap_or_default() {
        v[k] = x;
    }
    let c: Chat = serde_json::from_value(v).unwrap();
    write_chat(&c).unwrap();
    read_chat(&c.id).unwrap()
}

#[test]
fn which_kinds_get_which() {
    let names = |k: Kind| own_tools(k).iter().map(|t| t.name).collect::<Vec<_>>();
    let all =
        ["chats_list", "chat_read", "chat_start", "chat_send", "chat_stop", "chat_rename", "chat_to_project", "go_to"];
    assert!(all.iter().all(|n| names(Kind::Chat).contains(n)), "a plain chat gets them all");
    assert!(!names(Kind::Talk).contains(&"chat_start") && names(Kind::Talk).contains(&"chat_send"));
    let del = re::build("delete|remove");
    let chats = re::build("^(chats?_|go_)");
    assert!(!names(Kind::Chat).iter().filter(|n| chats.is_match(n)).any(|n| del.is_match(n)), "no tool deletes a chat");
    let code = names(Kind::Code);
    let set: std::collections::HashSet<_> = code.iter().collect();
    assert_eq!(set.len(), code.len(), "one name, one tool");
}

struct World {
    alpha: String,
    w1: String,
    asker: String,
    talky: String,
}
fn world(code: &std::path::Path) -> World {
    let alpha = code.join("alpha");
    std::fs::create_dir_all(&alpha).unwrap();
    std::fs::write(alpha.join("readme.md"), "# alpha").unwrap();
    let alpha = alpha.to_string_lossy().into_owned();
    let w1 = chat(
        "[TEST] alpha worker",
        json!({ "project": "p-alpha-test", "code": { "folder": alpha, "allow": "edits" }, "place": { "kind": "folder", "path": alpha } }),
    );
    // (Made by hand: making a project goes through code's workspace.)
    seed_project("p-alpha-test", "[TEST] Alpha", &alpha);
    let f = crate::store::data().join("projects").join("p-alpha-test.json");
    let mut p: Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
    p["chats"] = json!([w1.id]);
    std::fs::write(&f, p.to_string()).unwrap();
    let asker = chat("[TEST] the asker", json!({}));
    let long = "The oldest is from March, 40 euros. ".repeat(80);
    let talky = chat(
        "[TEST] invoices talk",
        json!({ "messages": [
            { "role": "user", "text": "How much do I owe for the invoices?", "at": 1 },
            { "role": "assistant", "parts": [{ "type": "text", "text": "You owe 120 euros in total." }], "model": "nope::x", "at": 2 },
            { "role": "user", "text": "And the oldest one?", "at": 3 },
            { "role": "assistant", "parts": [{ "type": "text", "text": long }], "model": "nope::x", "at": 4 },
        ] }),
    );
    World { alpha, w1: w1.id, asker: asker.id, talky: talky.id }
}

#[test]
fn the_chat_tools() {
    let _data = crate::store::testing::folder();
    let base = tempfile::tempdir().unwrap();
    let w = world(&base.path().join("code"));
    task::run(main(w, base.path().join("code")));
}

async fn main(w: World, code: std::path::PathBuf) {
    let asked = Asked::default();
    let c = |k: Kind| ctx(&w.asker, k, true);
    let text = |name: &'static str, a: Value, cx| async move {
        call(name, a, cx, None).await.unwrap_or_else(|e| panic!("{name}: {}", e.message)).text
    };

    // ---- Finding and reading ----
    let all = text("chats_list", json!({}), c(Kind::Chat)).await;
    assert!(all.contains(&w.talky) && all.contains(&w.w1) && all.contains("(this chat)"), "{all}");
    let by_words = text("chats_list", json!({ "words": "oldest" }), c(Kind::Chat)).await;
    assert!(
        by_words.contains(&w.talky) && !by_words.contains(&w.w1) && by_words.to_lowercase().contains("oldest"),
        "{by_words}"
    );
    let by_project = text("chats_list", json!({ "project": "[TEST] Alpha" }), c(Kind::Chat)).await;
    assert!(by_project.contains(&w.w1) && !by_project.contains(&w.talky), "{by_project}");
    let none = text("chats_list", json!({ "project": "none" }), c(Kind::Chat)).await;
    assert!(none.contains(&w.talky) && !none.contains(&w.w1), "{none}");
    let working = text("chats_list", json!({ "state": "working" }), c(Kind::Chat)).await;
    assert!(working.starts_with("No chats"), "{working}");
    let in_code = text("chats_list", json!({}), ctx(&w.w1, Kind::Code, true)).await;
    assert!(in_code.contains(&w.w1) && !in_code.contains(&w.talky) && in_code.contains("(this chat)"), "{in_code}");
    let r = refusal("chats_list", json!({ "project": "zzz nothing" }), c(Kind::Chat), None).await;
    assert!(r.contains("no project"), "{r}");
    let last = text("chat_read", json!({ "chat": "invoices talk" }), c(Kind::Chat)).await;
    assert!(last.contains("The oldest is from March") && last.contains("finished") && js::len(&last) < 7000, "{last}");
    let msgs = text("chat_read", json!({ "chat": w.talky, "messages": 3 }), c(Kind::Talk)).await;
    assert!(
        msgs.contains("Its last 3 messages")
            && msgs.contains("The user")
            && msgs.contains('…')
            && !msgs.contains("How much do I owe"),
        "{msgs}"
    );
    let r = refusal("chat_read", json!({ "chat": "no such thing at all" }), c(Kind::Chat), None).await;
    assert!(r.contains("no chat"), "{r}");
    chat("[TEST] twin one", json!({}));
    chat("[TEST] twin two", json!({}));
    let r = refusal("chat_read", json!({ "chat": "twin" }), c(Kind::Chat), None).await;
    assert!(r.contains("More than one"), "{r}");

    // ---- Renaming ----
    asked.clear();
    let kept =
        call("chat_rename", json!({ "chat": w.talky, "name": "[TEST] Invoices" }), c(Kind::Chat), asked.says(false));
    let kept = kept.await.unwrap().text;
    assert_eq!(asked.get(0), "Rename the chat \"[TEST] invoices talk\" to \"[TEST] Invoices\"?");
    assert!(read_chat(&w.talky).unwrap().title == "[TEST] invoices talk" && kept.contains("said no"));
    call("chat_rename", json!({ "chat": w.talky, "name": "[TEST] Invoices" }), c(Kind::Code), asked.says(true))
        .await
        .unwrap();
    assert_eq!(read_chat(&w.talky).unwrap().title, "[TEST] Invoices");
    let aloud = text("chat_rename", json!({ "chat": "this", "name": "[TEST] voice" }), c(Kind::Talk)).await;
    assert!(
        aloud.contains("Not done yet")
            && aloud.contains("Rename this chat (\"[TEST] the asker\") to \"[TEST] voice\"?"),
        "{aloud}"
    );
    assert_eq!(read_chat(&w.asker).unwrap().title, "[TEST] the asker");

    // ---- Starting: what's refused before anything is asked ----
    asked.clear();
    let start = |a: Value, cx| {
        let ask = asked.says(true);
        async move { refusal("chat_start", a, cx, ask).await }
    };
    let r = start(
        json!({ "message": "hi", "project": "[TEST] Alpha", "model": "claude-code::haiku", "mode": "all" }),
        c(Kind::Chat),
    )
    .await;
    assert!(r.contains("Bypass"), "{r}");
    let r = start(
        json!({ "message": "hi", "project": "[TEST] Alpha", "model": "claude-code::haiku", "mode": "edits" }),
        c(Kind::Chat),
    )
    .await;
    assert!(r.contains("plan or ask mode at most"), "{r}");
    let r = start(json!({ "message": "hi", "model": "nope::x" }), c(Kind::Chat)).await;
    assert!(r.contains("no model"), "{r}");
    let r = start(json!({ "message": " " }), c(Kind::Chat)).await;
    assert!(r.contains("message"), "{r}");
    let mid = chat("[TEST] mid", json!({ "startedBy": w.asker }));
    let deep = chat("[TEST] deep", json!({ "startedBy": mid.id }));
    let r = start(json!({ "message": "hi", "model": "claude-code::haiku" }), ctx(&deep.id, Kind::Chat, true)).await;
    assert!(r.contains("can't start more"), "{r}");
    assert_eq!(asked.len(), 0, "nothing asked for what's refused");
    let before = crate::store::chat_infos().len();
    let a = json!({ "message": "Say OK.", "project": "[TEST] Alpha", "model": "claude-code::haiku", "title": "[TEST] would be" });
    let not = call("chat_start", a, c(Kind::Chat), asked.says(false)).await.unwrap().text;
    let want = r#"^Start a new chat "\[TEST\] would be" in the project "\[TEST\] Alpha", where it asks before it changes anything, with haiku, and send it: "Say OK\."\?$"#;
    assert!(re::build(want).is_match(&asked.get(0)), "{}", asked.get(0));
    assert!(crate::store::chat_infos().len() == before && not.contains("said no"), "{not}");

    // ---- Sending and stopping: asked, unless it's this chat's own work ----
    asked.clear();
    let no =
        call("chat_send", json!({ "chat": w.talky, "message": "What about April?" }), c(Kind::Chat), asked.says(false));
    let no = no.await.unwrap().text;
    assert_eq!(asked.get(0), "Send the chat \"[TEST] Invoices\" this message: \"What about April?\"?");
    assert!(no.contains("said no") && read_chat(&w.talky).unwrap().messages.len() == 4);
    let r = refusal("chat_send", json!({ "chat": w.asker, "message": "x" }), c(Kind::Chat), asked.says(true)).await;
    assert!(r.contains("itself"), "{r}");
    let idle = call("chat_stop", json!({ "chat": w.talky }), c(Kind::Chat), asked.says(true)).await.unwrap().text;
    assert!(idle.contains("isn't working") && asked.len() == 1, "{idle}");
    let hops: Vec<Value> = (0..8)
        .map(|i| json!({ "role": "user", "text": "hi", "from": { "chatId": w.talky, "title": "x" }, "at": i }))
        .collect();
    let busy = chat("[TEST] hops", json!({ "messages": hops }));
    let r = refusal(
        "chat_send",
        json!({ "chat": w.talky, "message": "x" }),
        ctx(&busy.id, Kind::Chat, true),
        asked.says(true),
    )
    .await;
    assert!(r.contains("for a while without the user"), "{r}");

    // ---- Going to a place ----
    let go = |a: Value, cx| async move { refusal("go_to", a, cx, None).await };
    let alpha = json!("[TEST] Alpha");
    assert!(
        go(json!({ "place": "project", "which": alpha }), ctx(&w.asker, Kind::Talk, false))
            .await
            .contains("only for when the user asks")
    );
    assert!(go(json!({ "place": "project", "which": "zzz nothing" }), c(Kind::Chat)).await.contains("no project"));
    assert!(
        go(json!({ "place": "project", "which": alpha, "file": "nope.md" }), c(Kind::Chat)).await.contains("no file")
    );
    let out = go(json!({ "place": "project", "which": alpha, "file": "..\\beta\\x" }), c(Kind::Chat)).await;
    assert!(out.contains("isn't in the project's folder"), "{out}");
    let other =
        chat("[TEST] coder", json!({ "code": { "folder": code.join("beta").to_string_lossy(), "allow": "ask" } }));
    let r = go(json!({ "place": "project", "which": alpha, "chat": other.id }), c(Kind::Chat)).await;
    assert!(r.contains("isn't a chat of the project"), "{r}");
    assert!(go(json!({ "place": "settings", "settings": "colours" }), c(Kind::Chat)).await.contains("no page"));
    assert!(go(json!({ "place": "kitchen" }), c(Kind::Chat)).await.contains("no place"));
    let nobody = text("go_to", json!({ "place": "project", "which": alpha, "file": "readme.md" }), c(Kind::Chat)).await;
    assert!(nobody.contains("No window shows this chat"), "{nobody}");
    assert_eq!(asked.len(), 1, "go: never asked");
    let _ = w.alpha;
}

#[test]
#[ignore = "needs apps (live_apps: go_to an app, Mail) and code (workspace: chat_to_project makes a project)"]
fn into_a_project_and_to_an_app() {
    let _data = crate::store::testing::folder();
    let base = tempfile::tempdir().unwrap();
    let code = base.path().join("code");
    let w = world(&code);
    task::run(async move {
        let asked = Asked::default();
        let c = ctx(&w.asker, Kind::Chat, true);
        let r = refusal("go_to", json!({ "place": "app", "which": "zzz" }), c.clone(), None).await;
        assert!(r.contains("no app"), "{r}");
        let r = refusal("go_to", json!({ "place": "mail" }), c.clone(), None).await;
        assert!(r.contains("Mail isn't set up"), "{r}");
        let beta = code.join("beta");
        std::fs::create_dir_all(&beta).unwrap();
        let beta = beta.to_string_lossy().into_owned();
        let coder = chat("[TEST] coder", json!({ "code": { "folder": beta, "allow": "ask" } }));
        call("chat_to_project", json!({ "chat": coder.id }), c.clone(), asked.says(false)).await.unwrap();
        assert_eq!(
            asked.get(0),
            format!("Make the folder {beta} a project \"beta\", with the chat \"[TEST] coder\" as its first chat?")
        );
        assert!(read_chat(&coder.id).unwrap().project.is_none());
        let moved = call("chat_to_project", json!({ "chat": coder.id }), c.clone(), asked.says(true)).await.unwrap();
        let pb = crate::projects::project_list().into_iter().find(|p| p.folder == beta).expect("the project");
        assert!(
            read_chat(&coder.id).unwrap().project.as_deref() == Some(pb.id.as_str()) && pb.chats.contains(&coder.id)
        );
        assert!(matches!(moved.made, Some(crate::shared::types::Made::Project { .. })));
        let another = chat("[TEST] another coder", json!({ "code": { "folder": beta, "allow": "ask" } }));
        asked.clear();
        call("chat_to_project", json!({ "chat": another.id }), c.clone(), asked.says(true)).await.unwrap();
        assert_eq!(
            asked.get(0),
            format!(
                "Move the chat \"[TEST] another coder\" into the project \"beta\" (it works in its folder, {beta})?"
            )
        );
        assert_eq!(read_chat(&another.id).unwrap().project.as_deref(), Some(pb.id.as_str()));
        let r = refusal("chat_to_project", json!({ "chat": another.id }), c.clone(), asked.says(true)).await;
        assert!(r.contains("already"), "{r}");
        let r = refusal("chat_to_project", json!({ "chat": w.talky }), c, asked.says(true)).await;
        assert!(r.contains("doesn't work in a folder"), "{r}");
    });
}
