// Who may ask what (respond.rs, the server's own checks), the built page, and the wallpaper's routes.
use super::respond::{from_page, refused};
use crate::base::serve::{Server, listen_free};
use crate::base::{Rc, Value, json, reply, task};

/// A server: `/who` answers what respond.rs makes of the request, the rest is the real handler.
async fn server(prod: bool) -> (Server, String) {
    let (l, port) = listen_free(19_900, 300).await.unwrap();
    let real = super::handler(prod);
    let s = Server::start(
        l,
        Rc::new(move |req| {
            let real = real.clone();
            Box::pin(async move {
                if req.head("x-who").is_some() {
                    return reply::json(200, &json!({ "refused": refused(&req), "page": from_page(&req) }));
                }
                // (The wallpaper's routes, without the groups before them.)
                if req.path().starts_with("/api/wallpaper") {
                    let r = super::settings_routes::settings_routes(&req).await;
                    return r.ok().flatten().unwrap_or_else(|| reply::json(599, &json!({})));
                }
                real(req).await
            })
        }),
    );
    (s, format!("http://127.0.0.1:{port}"))
}
async fn ask(
    at: &str,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
) -> (u16, String, reqwest::header::HeaderMap) {
    let mut r = crate::base::client::http().request(method.parse().unwrap(), format!("{at}{path}"));
    for (k, v) in headers {
        r = r.header(*k, *v);
    }
    let res = r.send().await.unwrap();
    let (status, headers) = (res.status().as_u16(), res.headers().clone());
    (status, res.text().await.unwrap_or_default(), headers)
}
async fn who(at: &str, method: &str, path: &str, headers: &[(&str, &str)]) -> (bool, bool) {
    let mut headers = headers.to_vec();
    headers.push(("x-who", "1"));
    let (_, body, _) = ask(at, method, path, &headers).await;
    let v: Value = serde_json::from_str(&body).unwrap();
    (v["refused"].as_bool().unwrap(), v["page"].as_bool().unwrap())
}

#[test]
fn who_may_ask() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let (_s, at) = server(false).await;
        let local = [("host", "localhost:5180")];
        assert_eq!(who(&at, "GET", "/who", &local).await, (false, false), "a command on this computer");
        let page = [("host", "localhost:5180"), ("origin", "http://localhost:5180"), ("sec-fetch-site", "same-origin")];
        assert_eq!(who(&at, "POST", "/who", &page).await, (false, true), "the page itself");
        let vite = [("host", "127.0.0.1:5180"), ("origin", "http://127.0.0.1:5173"), ("sec-fetch-site", "same-site")];
        assert_eq!(who(&at, "POST", "/who", &vite).await, (false, false), "another port here: not the page's own");
        let other = [("host", "localhost:5180"), ("origin", "https://evil.example")];
        assert_eq!(who(&at, "POST", "/who", &other).await, (true, false), "another site");
        let sneaky = [("host", "localhost:5180"), ("origin", "http://localhost.evil.example")];
        assert_eq!(who(&at, "GET", "/who", &sneaky).await.0, true);
        let phone = [("host", "pc.tail1.ts.net")];
        assert_eq!(who(&at, "GET", "/who", &phone).await.0, true, "an unpaired phone");
        let forwarded = [("host", "localhost"), ("x-forwarded-for", "100.64.0.9")];
        assert_eq!(who(&at, "GET", "/who", &forwarded).await.0, true, "the tailnet saying it's localhost");
        // A sandboxed preview: its own files, read only.
        let null = [("host", "localhost:5180"), ("origin", "null")];
        assert_eq!(who(&at, "GET", "/api/code/site/x/a.js", &null).await.0, false);
        assert_eq!(who(&at, "GET", "/api/settings", &null).await.0, true);
        assert_eq!(who(&at, "POST", "/api/code/site/x/a.js", &null).await.0, true);
    });
}

#[test]
fn the_server_turns_away_what_isnt_for_it() {
    let data = crate::store::testing::folder();
    let cookie = pair(data.path());
    task::run(async {
        let (_s, at) = server(false).await;
        let (status, body, h) = ask(&at, "GET", "/api/settings", &[("host", "pc.tail1.ts.net")]).await;
        assert_eq!((status, body.as_str()), (403, r#"{"error":"This only answers on this computer."}"#));
        assert_eq!(h["cache-control"], "no-store");
        let evil = [("host", "localhost:1"), ("origin", "https://evil.example")];
        assert_eq!(ask(&at, "POST", "/api/chats/x", &evil).await.0, 403);
        assert_eq!(ask(&at, "GET", "/api/drive/list", &evil).await.0, 403);
        assert_eq!(ask(&at, "GET", "/api/drive-shares", &evil).await.0, 403);
        // The MCP line: only the harness here, never a page or a phone.
        let (status, body, _) =
            ask(&at, "POST", "/mcp/token", &[("host", "localhost:1"), ("origin", "http://localhost:1")]).await;
        assert_eq!((status, body.as_str()), (403, r#"{"error":"Not for you."}"#));
        assert_eq!(ask(&at, "POST", "/mcp/token", &[("host", "pc.tail1.ts.net")]).await.0, 403);
        // A paired phone gets the API, never a terminal.
        let phone = [("host", "pc.tail1.ts.net"), ("cookie", cookie.as_str())];
        assert_eq!(ask(&at, "GET", "/api/remote/me", &phone).await.1, r#"{"paired":true}"#);
        let socket = [
            ("host", "pc.tail1.ts.net"),
            ("cookie", cookie.as_str()),
            ("connection", "Upgrade"),
            ("upgrade", "websocket"),
            ("sec-websocket-version", "13"),
            ("sec-websocket-key", "dGhlIHNhbXBsZSBub25jZQ=="),
        ];
        for p in ["/api/term/ws?id=x", "/api/code/lsp/ws"] {
            let (status, _, h) = ask(&at, "GET", p, &socket).await;
            assert_eq!((status, &h["connection"]), (400, &"close".parse().unwrap()), "{p}");
        }
        let (status, body, h) = ask(&at, "GET", "/", &[("host", "localhost:1")]).await;
        assert_eq!(status, 404);
        assert_eq!(body, "This is the API. The page is served by Vite while developing (npm run dev).");
        assert_eq!(h["content-type"], "text/plain");
        // (A pairing code is asked for before the phone is paired.)
        let (status, _, _) = ask(&at, "POST", "/api/remote/claim", &[("host", "pc.tail1.ts.net")]).await;
        assert_eq!(status, 403);
    });
}
/// A phone paired by hand: its cookie.
fn pair(data: &std::path::Path) -> String {
    let key = "the-phones-key";
    let hash = hex::encode(<sha2::Sha256 as sha2::Digest>::digest(key.as_bytes()));
    let state = json!({ "on": true, "devices": [{ "id": "d1", "name": "Phone", "key": hash, "added": 1, "seen": 1 }] });
    std::fs::write(data.join("remote.json"), state.to_string()).unwrap();
    format!("am_device={key}")
}

#[test]
fn the_built_page() {
    let _data = crate::store::testing::folder();
    let root = tempfile::tempdir().unwrap();
    let dist = root.path().join("dist");
    std::fs::create_dir_all(dist.join("assets")).unwrap();
    std::fs::create_dir_all(root.path().join("dist-old")).unwrap();
    std::fs::write(dist.join("index.html"), "<html>").unwrap();
    std::fs::write(dist.join("assets").join("a.js"), "js").unwrap();
    std::fs::write(root.path().join("dist-old").join("secret.txt"), "secret").unwrap();
    // SAFETY: only this test's server reads it.
    unsafe { std::env::set_var("PORTAL_DIST", &dist) };
    task::run(async {
        let (_s, at) = server(true).await;
        let h = [("host", "localhost:1")];
        let (status, body, head) = ask(&at, "GET", "/assets/a.js", &h).await;
        assert_eq!((status, body.as_str()), (200, "js"));
        assert_eq!(head["content-type"], "text/javascript");
        assert_eq!(head["cache-control"], "public, max-age=31536000, immutable");
        assert_eq!(head["x-frame-options"], "SAMEORIGIN");
        let (status, body, head) = ask(&at, "GET", "/projects/x", &h).await;
        assert_eq!((status, body.as_str()), (200, "<html>"), "the page for any address of it");
        assert_eq!(head["content-security-policy"], "frame-ancestors 'self'");
        assert_eq!(ask(&at, "GET", "/..%2Fdist-old%2Fsecret.txt", &h).await.1, "<html>", "never outside dist");
        assert_eq!(ask(&at, "GET", "/%E0%A4%A", &h).await.0, 400, "an address that can't be read");
    });
    // SAFETY: as above.
    unsafe { std::env::remove_var("PORTAL_DIST") };
}

#[test]
fn the_wallpaper_route() {
    let data = crate::store::testing::folder();
    task::run(async {
        let (_s, at) = server(false).await;
        let send = |b: Value| {
            let at = at.clone();
            async move {
                let r = crate::base::client::http()
                    .post(format!("{at}/api/wallpaper"))
                    .header("host", "localhost:1")
                    .json(&b);
                let r = r.send().await.unwrap();
                (r.status().as_u16(), r.json::<Value>().await.unwrap())
            }
        };
        let bad = send(json!({ "which": "dusk", "data": "data:image/png;base64,AAAA" })).await;
        assert_eq!(bad.0, 400);
        let gif = format!(
            "data:image/png;base64,{}",
            base64::Engine::encode(&base64::engine::general_purpose::STANDARD, b"GIF89a.....")
        );
        assert_eq!(
            send(json!({ "which": "dark", "data": gif })).await,
            (200, json!({ "url": "/api/wallpaper/dark.gif" }))
        );
        assert!(data.path().join("wallpaper-dark.gif").is_file(), "kept as what the bytes say");
        let text = format!(
            "data:image/png;base64,{}",
            base64::Engine::encode(&base64::engine::general_purpose::STANDARD, b"hello")
        );
        assert_eq!(send(json!({ "which": "dark", "data": text })).await.0, 400);
        let (status, body, head) = ask(&at, "GET", "/api/wallpaper/dark.gif", &[("host", "localhost:1")]).await;
        assert_eq!((status, body.as_str()), (200, "GIF89a....."));
        assert_eq!(head["content-type"], "image/gif");
        assert_eq!(head["cache-control"], "private, max-age=300");
        let (status, _, _) = ask(&at, "GET", "/api/wallpaper/light.png", &[("host", "localhost:1")]).await;
        assert_eq!(status, 404);
        let big = super::wallpaper_file(true, "webp").await;
        assert!(big.is_none(), "none that isn't there");
        std::fs::write(data.path().join("wallpaper-light.gif"), vec![1u8; 500_000]).unwrap();
        assert_eq!(super::wallpaper_file(false, "gif").await.unwrap().kind, "image/gif", "a GIF goes as it is");
    });
}

/// A noisy PNG (noise doesn't pack small, so it's large), with a see-through corner.
fn noisy(width: u32, height: u32) -> Vec<u8> {
    let mut px = image::RgbaImage::new(width, height);
    let mut seed = 0x2545_f491_u32;
    for (i, p) in px.pixels_mut().enumerate() {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        let [a, b, c, _] = seed.to_le_bytes();
        *p = image::Rgba([a, b, c, if i < 1000 { 0 } else { 255 }]);
    }
    let mut out = std::io::Cursor::new(Vec::new());
    px.write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

#[test]
#[ignore = "needs the built program (locked::TEST_EXE)"]
fn a_large_wallpaper_goes_as_a_smaller_webp() {
    let data = crate::store::testing::folder();
    task::run(async {
        let png = noisy(3000, 1200);
        let file = data.path().join("wallpaper-light.png");
        std::fs::write(&file, &png).unwrap();
        let got = super::wallpaper_file(false, "png").await.unwrap();
        assert_eq!(got.kind, "image/webp");
        assert!(got.size < png.len() as u64);
        let made = image::load_from_memory(&std::fs::read(&got.file).unwrap()).unwrap();
        assert_eq!(made.width(), 2560);
        assert!(made.color().has_alpha());
        assert_eq!(std::fs::read(&file).unwrap(), png, "the picture left as it was");
        // Made once, and again when the picture is newer.
        let when = std::fs::metadata(&got.file).unwrap().modified().unwrap();
        crate::base::sleep(30).await;
        let again = super::wallpaper_file(false, "png").await.unwrap();
        assert_eq!(std::fs::metadata(&again.file).unwrap().modified().unwrap(), when);
        std::fs::write(&file, noisy(1000, 800)).unwrap();
        let newer = super::wallpaper_file(false, "png").await.unwrap();
        assert_eq!(image::load_from_memory(&std::fs::read(&newer.file).unwrap()).unwrap().width(), 1000);
    });
}
