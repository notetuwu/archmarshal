// The apps against a small app made here: its manifest, its tools called (a whole answer and lines), and the apps that
// are part of the portal.
use super::*;
use crate::base::serve::{Server, listen_free};
use crate::base::{reply, task};
use std::cell::RefCell;

fn ctx(lines: Rc<RefCell<Vec<String>>>) -> RunContext {
    RunContext {
        context: ToolContext { chat: "c1".into(), ..Default::default() },
        signal: Signal::new(),
        status: Rc::new(move |s: &str| lines.borrow_mut().push(s.into())),
        ask: None,
    }
}

async fn app() -> (Server, String) {
    let (l, port) = listen_free(19_600, 200).await.unwrap();
    let s = Server::start(
        l,
        Rc::new(|req: Rc<Req>| {
            Box::pin(async move {
                match req.path() {
                    "/api/portal/manifest" => reply::json(
                        200,
                        &json!({
                            "protocol": 1, "id": "trips", "name": "Trips", "description": "Trips.", "version": "1.2",
                            "tools": [
                                { "name": "plan_trip", "description": "Plans.", "saying": "Planning" },
                                { "name": "slow", "description": "Lines.", "hidden": true },
                            ],
                        }),
                    ),
                    "/api/portal/tools/plan_trip" => {
                        let b = req.json().await.unwrap();
                        assert!(req.header("x-portal-token").len() > 10);
                        reply::json(
                            200,
                            &json!({ "text": format!("to {}", b["args"]["to"]), "card": { "title": "T" } }),
                        )
                    }
                    "/api/portal/tools/slow" => {
                        let (out, r) = reply::ndjson();
                        out.line(&json!({ "type": "status", "text": "Checking the roads…" }));
                        out.write("not json\n");
                        out.line(&json!({ "type": "result", "text": "" }));
                        r
                    }
                    _ => reply::json(404, &json!({ "error": "No such thing" })),
                }
            })
        }),
    );
    (s, format!("http://127.0.0.1:{port}"))
}

#[test]
#[ignore = "needs share"]
fn added_apps_and_their_tools() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let (server, url) = app().await;
        let grants = json!({ "models": false, "gmail": false, "drive": false, "cloud": false });
        crate::store::write_settings(&json!({ "apps": [{ "url": url, "enabled": true, "grants": grants }] })).unwrap();
        let apps = live_apps().await;
        let ids: Vec<&str> = apps.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["trips", "mail", "drive", "web", "skills"]);
        let trips = &apps[0];
        assert!(trips.running && trips.version == "1.2" && trips.icon == "box");
        assert_eq!(trips.tools[0].name, "trips_plan_trip");
        assert_eq!(trips.tools[0].label, "plan trip");
        assert_eq!((trips.tools[0].saying.as_ref().unwrap())(&Map::new()), "Planning");
        assert!(trips.tools[1].hidden);

        let lines = Rc::new(RefCell::new(vec![]));
        let args = json!({ "to": "Rome" }).as_object().cloned().unwrap();
        let done = (trips.tools[0].run)(args, ctx(lines.clone())).await.unwrap();
        assert_eq!(done.result.text, "to \"Rome\"");
        assert_eq!(done.result.card.unwrap().title, "T");
        let done = (trips.tools[1].run)(Map::new(), ctx(lines.clone())).await.unwrap();
        assert_eq!(done.result.text, "(The tool said nothing.)");
        assert_eq!(*lines.borrow(), ["Checking the roads…"]);

        // It stops: shown as it was, without tools; a tool asked anyway says so.
        server.cut();
        let tool = trips.tools[0].clone();
        forget(&url);
        let apps = live_apps().await;
        assert!(!apps[0].running && apps[0].name == "Trips" && apps[0].tools.is_empty());
        assert_eq!(apps[0].problem, "not running at this address");
        let e = (tool.run)(Map::new(), ctx(lines)).await.err().unwrap();
        assert_eq!(e.message, "Trips isn't answering. Start it, then try again.");
    });
}

#[test]
#[ignore = "needs skills"]
fn the_portals_own() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let web = web::web_app();
        assert!(!web.enabled && web.problem == "web search isn't set up (Settings → Web search)");
        assert_eq!(web.tools.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["web_search", "web_read"]);
        let lines = Rc::new(RefCell::new(vec![]));
        let e = (web.tools[0].run)(Map::new(), ctx(lines.clone())).await.err().unwrap();
        assert_eq!(e.message, "Give the search words as `query`.");
        let skills = skills::skills_app();
        assert!(skills.guide.contains("None is installed yet."));
        let suggest = skills.tools.iter().find(|t| t.name == "skills_suggest").unwrap();
        let args = json!({ "topic": " Power   \"BI\" " }).as_object().cloned().unwrap();
        let done = (suggest.run)(args, ctx(lines.clone())).await.unwrap();
        let card = js::json(&done.result.card.unwrap());
        assert_eq!(
            card,
            r#"{"kicker":"Skill","title":"A skill for Power BI could help","text":"With instructions made for Power BI, the answer would be more exact.","actions":[{"label":"Recommend skills","primary":true,"do":"say","text":"Recommend skills for Power BI that I could install."},{"label":"Open Skills settings","do":"open","target":{"settings":"skills"}}]}"#
        );
        let install = skills.tools.iter().find(|t| t.name == "skills_install").unwrap();
        assert!(install.hidden);
        let e = (install.run)(Map::new(), ctx(lines)).await.err().unwrap();
        assert_eq!(e.message, "Only the user installs a skill, with the Install button.");
    });
}
