// Ollama's Update button and its routes (tests/program-update.test.ts's part of it), with stand-ins for Ollama's
// server, GitHub and the installer. Nothing real is installed, started or asked.
use super::update::latest_at;
use super::*;
use crate::ai::fake::{fake_models, serve, serve_routes};
use crate::base::*;
use crate::shared::program_update::JobPhase;
use std::cell::{Cell, RefCell};

thread_local! {
    static INSTALLED: Cell<bool> = const { Cell::new(true) };
    static GITHUB: Cell<bool> = const { Cell::new(true) };
}
async fn ask(base: &str, method: &str, path: &str, body: Value) -> (u16, Value) {
    let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap();
    let res = client::http().request(m, format!("{base}{path}")).body(js::json(&body)).send().await.unwrap();
    (res.status().as_u16(), res.json().await.unwrap_or(Value::Null))
}
async fn until(what: impl AsyncFn() -> bool) {
    for _ in 0..150 {
        if what().await {
            return;
        }
        sleep(100).await;
    }
    panic!("waited too long");
}

#[test]
#[ignore = "needs runs"]
fn updating_ollama() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let f = fake_models().await;
        crate::store::write_settings(&json!({ "ai": { "ollamaUrl": f.url(), "autoStart": { "ollama": false } } }))
            .unwrap();
        let (github, _g) = serve(Rc::new(|_req: Rc<Req>| {
            Box::pin(async {
                if GITHUB.get() {
                    reply::json(200, &json!({ "tag_name": "v0.40.22" }))
                } else {
                    reply::whole(403, &[], "")
                }
            }) as Soon<Reply>
        }))
        .await;
        latest_at(&github);
        let version = Rc::new(RefCell::new(f.version.borrow().clone()));
        let (v, f2) = (version.clone(), f.clone());
        let finish: Rc<RefCell<Option<tokio::sync::oneshot::Sender<i32>>>> = Rc::default();
        let install_kind = Rc::new(Cell::new(0));
        let (fin, kind) = (finish.clone(), install_kind.clone());
        SYSTEM.set(System {
            launcher: Some(Rc::new(|| INSTALLED.get().then(|| ("ollama".to_string(), vec!["serve".to_string()])))),
            program_version: Some(Rc::new(move || {
                let v = v.borrow().clone();
                Box::pin(async move { v })
            })),
            install: Some(Rc::new(move |line| {
                let (fin, kind, version, f) = (fin.clone(), kind.get(), version.clone(), f2.clone());
                Box::pin(async move {
                    match kind {
                        0 => {
                            line("Invoke-WebRequest : no connection");
                            Ok(1)
                        }
                        1 => Ok(0),
                        _ => {
                            line("Downloading 42%");
                            let (tx, rx) = tokio::sync::oneshot::channel();
                            fin.replace(Some(tx));
                            let code = rx.await.unwrap_or(1);
                            version.replace("0.40.22".into());
                            f.version.replace("0.40.22".into());
                            Ok(code)
                        }
                    }
                })
            })),
        });
        let (base, _s) = serve_routes(|req| {
            let req = req.clone();
            Box::pin(async move { handle_ollama(&req).await })
        })
        .await;

        // The version, a newer one, and not installed.
        let (_, s) = ask(&base, "POST", "/api/ollama/update/check", json!({})).await;
        assert_eq!((&s["installed"], &s["latest"], &s["newer"]), (&json!("0.40.1"), &json!("0.40.22"), &json!(true)));
        GITHUB.set(false);
        let (_, s) = ask(&base, "POST", "/api/ollama/update/check", json!({})).await;
        assert_eq!(
            (&s["installed"], &s["newer"], &s["checkError"]),
            (&json!("0.40.1"), &Value::Null, &json!("GitHub: HTTP 403"))
        );
        GITHUB.set(true);
        INSTALLED.set(false);
        assert_eq!(ask(&base, "POST", "/api/ollama/update/check", json!({})).await.1["managed"], json!(false));
        assert!(ollama_update().start().await.contains("isn't installed"));
        INSTALLED.set(true);

        // Not while a model downloads.
        let (status, p) = ask(&base, "POST", "/api/ollama/pull", json!({ "name": "tiny:1b" })).await;
        assert_eq!((status, &p["name"], &p["done"]), (202, &json!("tiny:1b"), &json!(false)));
        let (status, refused) = ask(&base, "POST", "/api/ollama/update", json!({})).await;
        assert_eq!(status, 409);
        assert!(js::text(&refused["error"]).contains("tiny:1b is downloading"));
        ask(&base, "POST", "/api/ollama/cancel", json!({ "name": "tiny:1b" })).await;
        until(async || {
            ask(&base, "GET", "/api/ollama", Value::Null).await.1["pulls"][0]["error"] == json!("Cancelled")
        })
        .await;
        assert_eq!(
            ask(&base, "POST", "/api/ollama/pull", json!({ "name": "no good" })).await.1["error"],
            json!("That isn't a model name.")
        );

        // Progress, the installer's error, an unchanged version, then updated.
        let run = async || {
            assert_eq!(ollama_update().start().await, "");
            ollama_update().settled(None).await.unwrap();
            ask(&base, "GET", "/api/ollama/update", Value::Null).await.1["job"].clone()
        };
        assert_eq!(run().await["error"], json!("Invoke-WebRequest : no connection"));
        install_kind.set(1);
        assert!(js::text(&run().await["error"]).contains("still 0.40.1"));
        install_kind.set(2);
        assert_eq!(ollama_update().start().await, "");
        until(async || ask(&base, "GET", "/api/ollama/update", Value::Null).await.1["job"]["pct"] == json!(42)).await;
        let job = ask(&base, "GET", "/api/ollama/update", Value::Null).await.1["job"].clone();
        assert_eq!(job["step"], json!("Downloading the installer…"));
        assert_eq!(ask(&base, "POST", "/api/ollama/pull", json!({ "name": "tiny:1b" })).await.0, 409);
        let (status, all) = ask(&base, "GET", "/api/ollama", Value::Null).await;
        assert_eq!(status, 200, "the page doesn't wait for the update");
        assert_eq!(all["models"][1]["name"], json!("qwen3:1.7b"));
        assert_eq!(all["models"][1]["loaded"], json!(true));
        finish.take().unwrap().send(0).unwrap();
        ollama_update().settled(None).await.unwrap();
        let (_, s) = ask(&base, "GET", "/api/ollama/update", Value::Null).await;
        assert_eq!(
            (&s["job"]["phase"], &s["installed"], &s["newer"]),
            (&json!(JobPhase::Done), &json!("0.40.22"), &json!(false))
        );
        SYSTEM.set(System::default());
    });
}

#[test]
fn reading_the_library() {
    let html = r#"<ul><li x><a href="/library/qwen3"><p class="a line-clamp-4">Qwen &amp; co</p>
        <span class="x text-indigo-600">tools</span><span class="x text-blue-600">8b</span>
        <span title="12,345 downloads">12K</span><span title="Updated 2 weeks ago">2 weeks ago</span></a></li>
        <li><a href="/library/cloudy"><span class="text-cyan-500">cloud</span></a></li></ul>"#;
    let m = library::parse_search(html);
    assert_eq!(m.len(), 2);
    assert_eq!((m[0].name.as_str(), m[0].description.as_str(), m[0].downloads), ("qwen3", "Qwen & co", 12345));
    assert_eq!((m[0].caps.clone(), m[0].sizes.clone()), (vec!["tools".to_string()], vec!["8b".to_string()]));
    assert!(m[1].cloud_only);
    let tags = r#"<a href="/library/qwen3:8b" x><span>5.2GB · 40K context window · Text input</span></a>
        <a href="/library/qwen3:8b">again</a><a href="/library/qwen3:32b">19GB - 25GB</a>"#;
    let t = library::parse_tags(tags, "qwen3");
    assert_eq!(t.len(), 2);
    assert_eq!((t[0].size_gb, t[0].context.as_str(), t[0].inputs.as_str()), (5.2, "40K", "Text"));
    assert_eq!(t[1].size_gb, if cfg!(target_os = "macos") { 19.0 } else { 25.0 });
}
