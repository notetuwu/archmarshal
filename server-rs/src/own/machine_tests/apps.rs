// The app tools with a real app: examples/hello-app on a free port, started hidden the way Archmarshal starts apps,
// and ended by its process id.
use super::refused;
use crate::base::*;
use crate::own::Kind;
use crate::own::apps::system;
use crate::own::testing::{Asked, call, ctx};
use crate::store::{read_settings, write_settings};
use std::cell::Cell;

const WIN: bool = cfg!(windows);

fn free_port(from: u16) -> u16 {
    (from..from + 200).find(|p| std::net::TcpListener::bind(("127.0.0.1", *p)).is_ok()).expect("a free port")
}

#[test]
#[ignore = "needs apps (live_apps, start_app, manifest_of, catalog_view)"]
fn the_apps() {
    let _data = crate::store::testing::folder();
    let pid = Rc::new(Cell::new(0u32));
    let p2 = pid.clone();
    task::run(async move {
        let out = futures_util::FutureExt::catch_unwind(std::panic::AssertUnwindSafe(main(p2))).await;
        // The test app, if it's still running: ended by the process id this test saw it listen with.
        if pid.get() != 0 {
            let _ = (system().end)(pid.get()).await;
        }
        if let Err(e) = out {
            std::panic::resume_unwind(e);
        }
    });
}

async fn main(app_pid: Rc<Cell<u32>>) {
    let mut chat = crate::store::new_chat();
    chat.title = "[TEST] own tools: apps".into();
    crate::store::write_chat(&chat).unwrap();
    let id = chat.id.clone();
    let asked = Asked::default();
    let c = || ctx(&id, Kind::Chat, true);
    let port = free_port(47911);
    let url = format!("http://127.0.0.1:{port}");
    let hello = std::env::current_dir().unwrap().join("..").join("examples").join("hello-app");
    let hello = crate::own::paths::resolve(&hello.to_string_lossy());
    let command =
        if WIN { format!("set PORT={port}&& node server.mjs") } else { format!("PORT={port} node server.mjs") };
    write_settings(&json!({ "apps": [{ "url": url, "enabled": true, "grants": { "models": false, "gmail": false, "drive": false, "cloud": false }, "start": { "cwd": hello, "command": command, "auto": false } }] })).unwrap();
    let listed = call("apps_list", json!({}), c(), None).await.unwrap().text;
    assert!(
        listed.contains(&url)
            && listed.contains("not running")
            && listed.contains(&command)
            && listed.contains("Mail (id mail)")
            && listed.contains("Settings → Apps: no tool changes it")
            && listed.contains("Trip planner (id trip)"),
        "{listed}"
    );
    refused(&asked, call("app_stop", json!({ "app": "Mail" }), c(), asked.says(true)), "part of Archmarshal").await;
    asked.clear();
    call("app_start", json!({ "app": url }), c(), asked.says(false)).await.unwrap();
    let tail = format!(
        "? Archmarshal runs {command} in {hello}, hidden in the background, and waits until it answers at {url}."
    );
    assert!(asked.get(0).ends_with(&tail), "{}", asked.get(0));
    let started = call("app_start", json!({ "app": url }), c(), asked.says(true)).await.unwrap().text;
    assert!(started.contains("is running"), "{started}");
    app_pid.set((system().listeners)(port).await.first().copied().unwrap_or(0));
    assert!(app_pid.get() > 0, "one program listens at its address");

    asked.clear();
    let r = call("app_restart", json!({ "app": "Notes" }), c(), asked.says(false)).await.unwrap().text;
    let want = format!(
        r"^Restart Notes: end the program node(\.exe)? \(process {}\) that answers at {}, then start it again with ",
        app_pid.get(),
        re::escape(&url)
    );
    assert!(re::build(&want).is_match(&asked.get(0)) && r.contains("said no"), "{}", asked.get(0));
    asked.clear();
    let no = call("app_remove", json!({ "app": "Notes" }), c(), asked.says(false)).await.unwrap().text;
    let want = r"^Remove Notes \(.*\) from Archmarshal\? Its tools leave the chat and its page the left bar; how Archmarshal starts it \(.*\) goes with it\. The app itself, its folder and its data stay as they are, and it keeps running\.$";
    assert!(re::build(want).is_match(&asked.get(0)) && no.contains("said no") && read_settings().apps.len() == 1);
    call("app_remove", json!({ "app": "Notes" }), c(), asked.says(true)).await.unwrap();
    assert!(read_settings().apps.is_empty(), "yes: out of the list");

    asked.clear();
    refused(&asked, call("app_add", json!({ "address": "127.0.0.1:4100/x" }), c(), asked.says(true)), "looks like")
        .await;
    let no = call("app_add", json!({ "address": format!("{url}/") }), c(), asked.says(false)).await.unwrap().text;
    assert_eq!(
        asked.get(0),
        format!("Add Notes ({url}) to Archmarshal? It offers 3 tools to the chat and a page of its own.")
    );
    assert!(no.contains("said no") && read_settings().apps.is_empty());
    call("app_add", json!({ "address": url }), c(), asked.says(true)).await.unwrap();
    let e = read_settings().apps[0].clone();
    let g = e.grants;
    assert!(e.url == url && e.enabled && !(g.models || g.gmail || g.drive || g.cloud) && e.start.is_none(), "{e:?}");

    asked.clear();
    let no = call("app_add", json!({ "catalog": "trip" }), c(), asked.says(false)).await.unwrap().text;
    let want = r"^Install Trip planner from https://github\.com/.+: download it into .+ \(git clone\), build it \(npm install, then npm run build\), add it to Archmarshal and start it with node dist/server/main\.js, hidden in the background";
    assert!(re::build(want).is_match(&asked.get(0)) && no.contains("said no"), "{}", asked.get(0));
    assert!(!crate::store::data().join("apps").exists());

    asked.clear();
    let no = call("app_stop", json!({ "app": "notes" }), c(), asked.says(false)).await.unwrap().text;
    let want = format!(r"^Stop Notes: end the program node(\.exe)? \(process {}\) that answers at", app_pid.get());
    let q = asked.get(0);
    assert!(re::build(&want).is_match(&q) && q.contains("can't start it again") && no.contains("said no"), "{q}");
    let stopped = call("app_stop", json!({ "app": "notes" }), c(), asked.says(true)).await.unwrap().text;
    let left = (system().listeners)(port).await;
    assert!(stopped.contains("is stopped") && left.is_empty(), "{stopped} {left:?}");
    app_pid.set(0);
}
