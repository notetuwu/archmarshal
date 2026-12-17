// Where a chat may make a project (wheres.rs), and the project tools with their asking (tools/), without a model:
// the functions are called with what a model might send. (tests/own-projects.test.ts)
use crate::base::*;
use crate::own::Kind;
use crate::own::testing::{Asked, call, ctx, refusal};
use crate::own::wheres::{Around, Known, Wanted, bad_name, place_of};
use crate::shared::types::{ChatMessage, Role};
use std::path::{MAIN_SEPARATOR as SEP, Path};

const WIN: bool = cfg!(windows);
fn p(a: &str, b: &str) -> String {
    Path::new(a).join(b).to_string_lossy().into_owned()
}
fn want(folder: Option<&str>, parent: Option<&str>, name: Option<&str>) -> Wanted {
    let v = |x: Option<&str>| x.map_or(Value::Null, |s| Value::String(s.into()));
    Wanted { folder: v(folder), parent: v(parent), name: v(name) }
}

#[test]
fn where_a_project_may_be_made() {
    let data_dir = crate::store::testing::folder();
    let base_dir = tempfile::tempdir().unwrap();
    let base = base_dir.path().to_string_lossy().into_owned();
    let data = data_dir.path().to_string_lossy().into_owned();
    let code = p(&base, "code");
    let (home, sys) = (p(&base, "home"), p(&base, "sys"));
    let (alpha, beta) = (p(&code, "alpha"), p(&code, "beta"));
    for d in [&code, &home, &sys, &alpha, &p(&alpha, "src"), &beta] {
        std::fs::create_dir_all(d).unwrap();
    }
    std::fs::write(p(&code, "notes.txt"), "a file").unwrap();
    let known = Known { id: "p-alpha".into(), name: "Alpha".into(), folder: alpha.clone(), folders: vec![] };
    let around =
        Around { projects: vec![known], data: data.clone(), home: Some(home.clone()), system: Some(vec![sys.clone()]) };
    let mut wrong: Vec<String> = vec![];
    let mut refused = |name: &str, w: Wanted, a: &Around, expect: &str| match place_of(&w, a) {
        Ok(pl) => wrong.push(format!("{name}: allowed {}", pl.folder)),
        Err(e) => {
            if !e.is("OwnRefused") || !re::build(expect).is_match(&e.message) {
                wrong.push(format!("{name}: {}", e.message));
            }
        }
    };
    refused("relative path", want(Some("code/x"), None, None), &around, "full path");
    refused("relative parent", want(None, Some("code"), Some("x")), &around, "full path");
    refused("nothing said", want(None, None, None), &around, "Say which folder");
    let root = Path::new(&base).ancestors().last().unwrap().to_string_lossy().into_owned();
    refused("drive root", want(Some(&root), None, None), &around, "top of a drive");
    if WIN {
        refused("drive without backslash", want(Some("C:x"), None, None), &around, "full path");
        refused("network path", want(Some(r"\\server\share\x"), None, None), &around, "network");
        refused("device path", want(Some(r"\\?\C:\x"), None, None), &around, "network or device");
    }
    refused("system folder itself", want(Some(&sys), None, None), &around, "system");
    refused("inside a system folder", want(None, Some(&sys), Some("x")), &around, "system");
    let no_sys = Around { system: None, ..around.clone() };
    refused("Windows itself", want(Some(r"C:\Windows\x"), None, None), &no_sys, if WIN { "system" } else { "." });
    refused("the profile folder", want(Some(&home), None, None), &around, "profile");
    refused("above the profile folder", want(Some(&base), None, None), &around, "profile|holds");
    refused("the data folder", want(Some(&data), None, None), &around, "data folder");
    refused("inside the data folder", want(None, Some(&data), Some("projects2")), &around, "data folder");
    let in_alpha = "inside the folder of the project \"Alpha\"";
    refused("inside a project", want(None, Some(&alpha), Some("sub")), &around, in_alpha);
    refused("an existing folder inside a project", want(Some(&p(&alpha, "src")), None, None), &around, in_alpha);
    refused("holds a project", want(Some(&code), None, None), &around, "holds the folder of the project \"Alpha\"");
    refused("a file", want(Some(&p(&code, "notes.txt")), None, None), &around, "is a file");
    let dotdot = format!("{code}{SEP}..{SEP}data");
    let around_dd = Around { data: p(&base, "data"), ..around.clone() };
    refused("dot dot out to the data folder", want(Some(&dotdot), None, None), &around_dd, "data folder");
    refused("parent missing", want(Some(&p(&p(&code, "nope"), "deeper")), None, None), &around, "doesn't exist");
    for bad in ["con", "NUL.txt", "a:b", "trail.", "a|b", "what?", "x*", "a\\b", "a/b", "..", "COM1", "lpt9.log"] {
        refused(
            &format!("bad name {bad:?}"),
            want(None, Some(&code), Some(bad)),
            &around,
            "name|isn't a folder|can't be|keeps",
        );
    }
    refused("bad name in a full path", want(Some(&p(&code, "aux")), None, None), &around, "keeps for itself");
    assert!(bad_name("invoices 2027").is_empty() && !bad_name("trail ").is_empty(), "a good name passes");
    let trail = place_of(&want(None, Some(&code), Some(" trail ")), &around).unwrap();
    assert_eq!(trail.folder, p(&code, "trail"), "spaces around a name are dropped");
    let same = place_of(&want(Some(&format!("{alpha}{SEP}")), None, None), &around).unwrap();
    assert_eq!(same.project.map(|k| k.id).as_deref(), Some("p-alpha"), "an existing project's folder answers with it");
    if WIN {
        let up = place_of(&want(Some(&alpha.to_uppercase()), None, None), &around).unwrap();
        assert_eq!(up.project.map(|k| k.id).as_deref(), Some("p-alpha"), "in other capitals");
    }
    let fresh = place_of(&want(None, Some(&code), Some("invoices")), &around).unwrap();
    assert!(!fresh.exists && fresh.folder == p(&code, "invoices"), "a new folder in the code folder");
    let dots = place_of(&want(Some(&format!("{alpha}{SEP}..{SEP}gamma")), None, None), &around).unwrap();
    assert_eq!(dots.folder, p(&code, "gamma"), "made plain first");
    let there = place_of(&want(Some(&beta), None, None), &around).unwrap();
    assert!(there.exists && there.project.is_none(), "an existing folder that isn't a project");
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
#[ignore = "needs code (workspace::used_folder, workspace::places)"]
fn the_project_tools_and_their_asking() {
    let _data = crate::store::testing::folder();
    let base_dir = tempfile::tempdir().unwrap();
    let code = p(&base_dir.path().to_string_lossy(), "code");
    let (alpha, beta) = (p(&code, "alpha"), p(&code, "beta"));
    for d in [&alpha, &beta] {
        std::fs::create_dir_all(d).unwrap();
    }
    task::run(tools(&code, &alpha, &beta));
}

async fn tools(code: &str, alpha: &str, beta: &str) {
    crate::projects::make_project(alpha, "Alpha").unwrap();
    let mut chat = crate::store::new_chat();
    chat.title = "[TEST] own tools".into();
    crate::store::write_chat(&chat).unwrap();
    let id = chat.id.clone();
    let c = |k: Kind| ctx(&id, k, true);
    let asked = Asked::default();
    let listed = call("projects_list", json!({}), c(Kind::Chat), None).await.unwrap().text;
    assert!(listed.contains("\"Alpha\"") && listed.contains(alpha), "the list names the project: {listed}");
    let first = listed.split("Where a new one would naturally go:\n").nth(1).unwrap_or("");
    assert!(first.starts_with(&format!("- {code} (1 project there)")), "the code folder first: {listed}");

    let said = call("project_make", json!({ "parent": code, "name": "invoices" }), c(Kind::Chat), asked.says(false));
    let said = said.await.unwrap().text;
    assert_eq!(asked.get(0), format!("Make the folder {} and a project \"invoices\" on it?", p(code, "invoices")));
    assert!(!Path::new(&p(code, "invoices")).exists() && said.contains("said no"), "no: nothing made: {said}");

    let made = call("project_make", json!({ "parent": code, "name": "invoices" }), c(Kind::Code), asked.says(true));
    let made = made.await.unwrap();
    assert_eq!(std::fs::read_dir(p(code, "invoices")).unwrap().count(), 0, "yes: the folder is there, empty");
    let inv = crate::projects::project_list().into_iter().find(|x| x.name == "invoices").expect("the project");
    assert_eq!(inv.folder, p(code, "invoices"));
    assert!(matches!(&made.made, Some(crate::shared::types::Made::Project { id, .. }) if *id == inv.id));

    asked.clear();
    let again = call("project_make", json!({ "folder": p(code, "invoices") }), c(Kind::Chat), asked.says(true));
    let again = again.await.unwrap();
    assert!(again.made.is_some() && asked.len() == 0, "a folder that is a project: that one, nothing asked");

    let on_beta =
        call("project_make", json!({ "folder": beta, "name": "Beta things" }), c(Kind::Chat), asked.says(true));
    let on_beta = on_beta.await.unwrap();
    assert_eq!(asked.get(0), format!("Make a project \"Beta things\" on the folder {beta}?"));
    assert!(matches!(&on_beta.made, Some(crate::shared::types::Made::Project { name, .. }) if name == "Beta things"));

    let nested = refusal("project_make", json!({ "parent": alpha, "name": "nested" }), c(Kind::Chat), asked.says(true));
    let nested = nested.await;
    assert!(nested.contains("inside the folder of the project \"Alpha\"") && !Path::new(&p(alpha, "nested")).exists());
    let no_ask = refusal("project_make", json!({ "parent": code, "name": "x" }), c(Kind::Chat), None).await;
    assert!(no_ask.contains("can't be asked") && !Path::new(&p(code, "x")).exists(), "{no_ask}");

    asked.clear();
    let ren = json!({ "project": "invoices", "name": "Invoices 2027" });
    call("project_rename", ren, c(Kind::Chat), asked.says(true)).await.unwrap();
    assert_eq!(asked.get(0), "Rename the project \"invoices\" to \"Invoices 2027\"?");
    assert_eq!(crate::projects::read_project(&inv.id).unwrap().name, "Invoices 2027");
    let chats = call("project_chats", json!({ "project": "Alpha" }), c(Kind::Chat), None).await.unwrap().text;
    assert!(chats.contains("has 0 chats"), "{chats}");

    // The conductor: proposed, asked aloud, confirmed only in a later message of the person's.
    let talked = call("project_make", json!({ "parent": code, "name": "spoken" }), c(Kind::Talk), None).await.unwrap();
    let spoken = p(code, "spoken");
    assert!(talked.text.contains("Not done yet") && talked.text.contains(&spoken) && !Path::new(&spoken).exists());
    let early = refusal("change_confirm", json!({ "allow": true }), c(Kind::Talk), None).await;
    assert!(early.contains("hasn't answered") && !Path::new(&spoken).exists(), "{early}");
    let mut chat = crate::store::read_chat(&id).unwrap();
    chat.messages.push(ChatMessage {
        role: Role::User,
        text: Some("yes".into()),
        at: js::now() + 5,
        ..Default::default()
    });
    crate::store::write_chat(&chat).unwrap();
    let news = refusal("change_confirm", json!({ "allow": true }), ctx(&id, Kind::Talk, false), None).await;
    assert!(news.contains("news from a task"), "{news}");
    let done = call("change_confirm", json!({ "allow": true }), c(Kind::Talk), None).await.unwrap();
    assert!(Path::new(&spoken).exists(), "the person's yes makes it: {}", done.text);
    assert!(matches!(&done.made, Some(crate::shared::types::Made::Project { name, .. }) if name == "spoken"));
    let once = refusal("change_confirm", json!({ "allow": true }), c(Kind::Talk), None).await;
    assert!(once.contains("Nothing waits"), "{once}");
    let chat_kind = refusal("change_confirm", json!({ "allow": true }), c(Kind::Chat), asked.says(true)).await;
    assert!(chat_kind.contains("no tool"), "change_confirm only for the conductor: {chat_kind}");
}
