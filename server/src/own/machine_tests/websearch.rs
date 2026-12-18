// The web search engine's tools, Docker stubbed: nothing is asked of the real one.
use super::refused;
use crate::base::*;
use crate::own::Kind;
use crate::own::testing::{Asked, call, ctx};
use crate::own::websearch_look::{Engine, set_engine};
use std::cell::RefCell;

#[derive(Clone, Default)]
struct Scene {
    docker: &'static str,
    container: String,
    mount: String,
    here: bool,
}

#[test]
fn the_web_search_engine() {
    let data = crate::store::testing::folder();
    let own = data.path().join("searxng").to_string_lossy().into_owned();
    let scene = Rc::new(RefCell::new(Scene { docker: "missing", ..Default::default() }));
    let calls: Rc<RefCell<Vec<Vec<String>>>> = Rc::default();
    let begun: Rc<RefCell<Vec<String>>> = Rc::default();
    let (s1, s2, s3, c1, b1, own1) =
        (scene.clone(), scene.clone(), scene.clone(), calls.clone(), begun.clone(), own.clone());
    set_engine(Engine {
        docker: Rc::new(move |args, _ms| {
            c1.borrow_mut().push(args.clone());
            let s = s1.clone();
            Box::pin(async move {
                let mut s = s.borrow_mut();
                match args[0].as_str() {
                    "version" if s.docker == "missing" => {
                        bail!("'docker' is not recognized as an internal or external command")
                    }
                    "version" if s.docker == "stopped" => bail!("error during connect"),
                    "version" => Ok("27.0".into()),
                    "inspect" if args.get(2).map(String::as_str) == Some("{{.State.Status}}") => {
                        if s.container.is_empty() {
                            bail!("No such object");
                        }
                        Ok(s.container.clone())
                    }
                    "inspect" => Ok(s.mount.clone()),
                    "stop" => {
                        s.container = "exited".into();
                        Ok(String::new())
                    }
                    _ => bail!("unexpected docker {}", args.join(" ")),
                }
            })
        }),
        begin: Rc::new(move |a| b1.borrow_mut().push(a.into())),
        job: Rc::new(|| None),
        answers: Rc::new(|| Box::pin(async { false })),
        installed: Rc::new(move || s2.borrow().here),
        url: Rc::new(move || if s3.borrow().here { "http://127.0.0.1:47716".into() } else { String::new() }),
        dir: Rc::new(move || own1.clone()),
    });
    let mut chat = crate::store::new_chat();
    chat.title = "[TEST] own tools: web search".into();
    crate::store::write_chat(&chat).unwrap();
    let id = chat.id.clone();
    let asked = Asked::default();
    let c = || ctx(&id, Kind::Chat, true);
    let set = |d: &'static str, container: &str, mount: &str, here: bool| {
        *scene.borrow_mut() = Scene { docker: d, container: container.into(), mount: mount.into(), here };
    };
    task::run(async {
        let st = call("search_engine_status", json!({}), c(), None).await.unwrap().text;
        assert!(st.contains("Docker isn't installed") && st.contains("isn't set up"), "{st}");
        let no = call("search_engine_setup", json!({}), c(), asked.says(false)).await.unwrap().text;
        if cfg!(windows) {
            let q = asked.get(0);
            assert!(q.contains("installs Docker Desktop") && q.contains("about 200 MB"), "{q}");
            assert!(no.contains("said no") && begun.borrow().is_empty(), "{no}");
        }
        refused(&asked, call("search_engine_start", json!({}), c(), asked.says(true)), "isn't set up").await;
        set("ok", "running", r"C:\elsewhere\data\searxng", false);
        refused(&asked, call("search_engine_setup", json!({}), c(), asked.says(true)), "shared and isn't made again")
            .await;
        refused(&asked, call("search_engine_start", json!({}), c(), asked.says(true)), "shared").await;
        refused(&asked, call("search_engine_stop", json!({}), c(), asked.says(true)), "shared").await;
        set("ok", "exited", &own, false);
        refused(&asked, call("search_engine_setup", json!({}), c(), asked.says(true)), "shared").await;
        set("stopped", "", "", true);
        asked.clear();
        call("search_engine_start", json!({}), c(), asked.says(false)).await.unwrap();
        let q = asked.get(0);
        assert!(q.contains("starts Docker Desktop first") && q.contains("Nothing is downloaded or installed"), "{q}");
        assert!(begun.borrow().is_empty());
        set("ok", "running", &own, true);
        asked.clear();
        call("search_engine_stop", json!({}), c(), asked.says(false)).await.unwrap();
        assert!(asked.get(0).contains("other copy of Archmarshal"), "{}", asked.get(0));
        assert!(!calls.borrow().iter().any(|a| a[0] == "stop"), "no: not stopped");
        call("search_engine_stop", json!({}), c(), asked.says(true)).await.unwrap();
        assert!(
            calls
                .borrow()
                .iter()
                .any(|a| a[0] == "stop" && a.get(1).map(String::as_str) == Some("archmarshal-searxng"))
        );
        let made = calls.borrow().iter().any(|a| ["rm", "run", "pull", "rmi", "create"].contains(&a[0].as_str()));
        assert!(!made && begun.borrow().is_empty(), "Docker was never asked to make, remove or download anything");
    });
}
