// The proxy against a small app made here: what it passes on, what it adds to a page, streams, and refusals.
use super::*;
use crate::base::{client, reply, serve, task};
use futures_util::StreamExt;

thread_local! {
    static LEFT: Cell<bool> = const { Cell::new(false) };
}
/// A small app: "/" is a page, "/echo" says what it was sent, "/slow" streams, "/wait" never answers.
async fn app() -> (Server, String) {
    let (l, port) = listen_free(19_700, 200).await.unwrap();
    let s = Server::start(
        l,
        Rc::new(|req: Rc<Req>| {
            Box::pin(async move {
                match req.path() {
                    "/" => reply::whole(
                        200,
                        &[("content-type", "text/html"), ("x-frame-options", "DENY"), ("set-cookie", "a=1")],
                        "<html><HEAD lang=x><title>A</title></head><body>hi</body></html>",
                    ),
                    "/echo" => {
                        let body = String::from_utf8_lossy(&req.bytes(1 << 20).await.unwrap()).to_string();
                        let heads: Map<String, Value> = req
                            .headers
                            .iter()
                            .map(|(k, v)| (k.to_string(), Value::String(v.to_str().unwrap_or("").into())))
                            .collect();
                        reply::json(201, &json!({ "body": body, "headers": heads, "target": req.target }))
                    }
                    "/wait" => {
                        req.gone.wait().await;
                        LEFT.set(true);
                        reply::whole(200, &[], "late")
                    }
                    _ => {
                        let (out, r) = reply::stream(200, &[("content-type", "text/plain")]);
                        out.write("one ");
                        go(async move {
                            sleep(300).await;
                            out.write("two");
                        });
                        r
                    }
                }
            })
        }),
    );
    (s, format!("http://127.0.0.1:{port}"))
}

#[test]
#[ignore = "needs share"]
fn passes_on_and_dresses_pages() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let (server, url) = app().await;
        start_proxies(19_950);
        let port = proxy_port(&url).await.unwrap();
        assert_eq!(proxy_port(&url).await.unwrap(), port);
        assert!(proxy_ports().contains(&port));
        let at = |p: &str| format!("http://127.0.0.1:{port}{p}");

        let r = client::http().get(at("/")).send().await.unwrap();
        assert_eq!(r.headers()["cache-control"], "no-store");
        assert!(r.headers().get("x-frame-options").is_none());
        assert_eq!(r.headers()["set-cookie"], "a=1");
        let page = r.text().await.unwrap();
        assert!(page.starts_with("<html><HEAD lang=x><script>window.__PORTAL__={\"name\":"), "{page}");
        assert!(page.contains("\"grants\":{\"models\":false,\"gmail\":false,\"drive\":false,\"cloud\":false}}"));
        assert!(page.contains("<style id=\"portal-theme\">") && page.contains("</style></head><body>hi"));

        let r = client::http()
            .post(at("/echo?x=1"))
            .header("origin", "http://localhost:5180")
            .header("referer", "http://localhost:5180/apps")
            .header("x-portal-token", "made up")
            .body("sent")
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 201);
        let v: Value = r.json().await.unwrap();
        assert_eq!(v["body"], "sent");
        assert_eq!(v["target"], "/echo?x=1");
        assert_eq!(v["headers"]["host"], url.trim_start_matches("http://"));
        assert_eq!(v["headers"]["origin"], url);
        assert!(v["headers"].get("referer").is_none());
        assert_eq!(v["headers"]["x-portal-token"], crate::app_share::headers_for(&url)[1].1);

        let mut r = client::http().get(at("/slow")).send().await.unwrap();
        assert_eq!(&r.chunk().await.unwrap().unwrap()[..], b"one ");
        let mut rest = r.bytes_stream();
        assert_eq!(&rest.next().await.unwrap().unwrap()[..], b"two");

        // The page leaves before the app answers: the app's request stops too.
        let asked = client::http().get(at("/wait")).timeout(std::time::Duration::from_millis(300)).send().await;
        assert!(asked.is_err());
        sleep(200).await;
        assert!(LEFT.get());

        let r = client::http().get(at("/")).header("origin", "https://elsewhere.com").send().await.unwrap();
        assert_eq!(r.status(), 403);
        assert_eq!(r.text().await.unwrap(), r#"{"error":"This only answers on this computer."}"#);
        let r = client::http().get(at("/")).header("x-forwarded-for", "1.2.3.4").send().await.unwrap();
        assert_eq!(r.status(), 403);

        // The app ends: a page says so, anything else is a 502.
        server.cut();
        sleep(50).await;
        let r = client::http().get(at("/")).send().await.unwrap();
        assert_eq!(r.status(), 200);
        let t = r.text().await.unwrap();
        assert!(t.contains("data-portal-down") && t.contains("This app isn't running"));
        let r = client::http().get(at("/x.js")).send().await.unwrap();
        assert_eq!(r.status(), 502);
        assert_eq!(r.text().await.unwrap(), r#"{"error":"The app isn't running."}"#);
        drop_proxy(&url);
        assert!(client::http().get(at("/")).send().await.is_err());
    });
}
