// What the apps are told of the SearXNG set up here, and whether it answers, with a stand-in for it. Docker isn't
// started, nor anything set up.
use super::*;
use crate::ai::fake::serve;

#[test]
fn set_up_and_answering() {
    task::run(async {
        let data = crate::store::testing::folder();
        state::set_port(None);
        assert!(!searxng_installed());
        assert_eq!((shared_searxng(), searxng_url()), (None, String::new()));
        assert!(!answers().await);
        assert!(!ensure_searxng().await, "not set up: nothing is started");

        let (url, _s) = serve(Rc::new(|req: Rc<Req>| {
            Box::pin(async move {
                let ok = req.path() == "/search" && req.q("format") == "json";
                reply::json(if ok { 200 } else { 404 }, &json!({ "results": [] }))
            }) as Soon<Reply>
        }))
        .await;
        let port: u16 = url.rsplit(':').next().unwrap().parse().unwrap();
        std::fs::write(data.path().join("searxng.json"), js::json(&json!({ "port": port }))).unwrap();
        std::fs::create_dir(data.path().join("searxng")).unwrap();
        state::set_port(None);
        assert!(searxng_installed());
        assert_eq!(shared_searxng(), Some(url.clone()));
        assert!(answers().await);
        assert!(ensure_searxng().await, "it answers: nothing is started");
        assert_eq!(folder(), data.path().join("searxng"));

        std::fs::write(data.path().join("searxng.json"), r#"{"port": 80}"#).unwrap();
        state::set_port(None);
        assert!(!searxng_installed(), "not a port it would be given");
        state::set_port(None);
    });
}
