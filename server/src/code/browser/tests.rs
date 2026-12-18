// The browser's tests: what's worked out without a browser (addresses, a pixel), and a real headless Edge or Chrome
// driven through a page of the test's own (ignored by default: it starts a browser).
use super::*;
use crate::base::{go, sleep, task};
use serde_json::{Value, json};
use std::io::Write;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[test]
fn only_pages_on_this_computer() {
    let _data = crate::store::testing::folder();
    let refused = |a: &str| pages::address_of("no-such-chat", a).unwrap_err();
    let e = refused("http://example.com/x");
    assert!(e.is("BrowserSays"));
    assert!(e.message.contains("not example.com. Tell the user"), "{}", e.message);
    let e = refused("ftp://127.0.0.1/");
    assert!(e.message.ends_with("not 127.0.0.1. Tell the user if you need that page; they can open it themselves."));
    assert_eq!(refused("  ").message, "Say which page: its address, for example http://localhost:3000.");
    assert_eq!(refused("index.html").message, "This chat has no folder, so only pages at localhost can be opened.");
    // (ſ isn't s to JavaScript's /i: "x.ſvg" isn't a file's name but an address, whose name is x.svg.)
    assert!(refused("x.ſvg").message.contains("not x.svg."));
    assert_eq!(pages::address_of("x", "localhost:3000").unwrap(), "http://localhost:3000/");
    assert_eq!(pages::address_of("x", "127.0.0.1:8080/a?b#c").unwrap(), "http://127.0.0.1:8080/a?b#c");
    assert_eq!(pages::address_of("x", "about:blank").unwrap(), "about:blank");
}

#[test]
fn no_page_yet() {
    let _data = crate::store::testing::folder();
    task::run(async {
        let e = click("no-browser", Some("x"), None).await.unwrap_err();
        assert!(e.message.starts_with("No page is open yet."), "{}", e.message);
        let e = click("no-browser", None, Some("  ")).await.unwrap_err();
        assert!(e.message.starts_with("Say what to click"));
        let e = inspect("no-browser", &json!({ "x": "a" })).await.unwrap_err();
        assert!(e.message.starts_with("Say what to look at"));
    });
}

#[test]
fn a_pixel() {
    // A 1×1 RGBA PNG of rgb(18, 52, 86) at alpha 120.
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    z.write_all(&[0u8, 18, 52, 86, 120]).unwrap();
    let idat = z.finish().unwrap();
    let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut chunk = |kind: &[u8], body: &[u8]| {
        png.extend((body.len() as u32).to_be_bytes());
        png.extend(kind);
        png.extend(body);
        png.extend([0; 4]);
    };
    chunk(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
    chunk(b"IDAT", &idat);
    chunk(b"IEND", &[]);
    assert_eq!(inspect::pixel_of(&png).unwrap(), "rgb(18, 52, 86) alpha 120 (#123456)");
    assert_eq!(inspect::pixel_of(b"\x89PNG\r\n\x1a\nbroken"), None);
}

const PAGE: &str = r#"<!doctype html><html><head><title>Test page</title><script src="/missing.js"></script></head>
<body style="height:3000px;margin:0"><h1 style="margin:0">Hello</h1><button onclick="document.querySelector('h1').textContent='Pressed'; console.error('boom', 42)">Press me</button>
<input id="name" placeholder="Your name"><select id="pick"><option>One</option><option>Two</option></select>
<a href="http://example.com/">away</a></body></html>"#;

/// A page of the test's own, on a free port.
async fn serve() -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    go(async move {
        while let Ok((mut s, _)) = listener.accept().await {
            go(async move {
                let mut buf = vec![0u8; 4096];
                let n = s.read(&mut buf).await.unwrap_or(0);
                let head = String::from_utf8_lossy(&buf[..n]).to_string();
                let path = head.split(' ').nth(1).unwrap_or("/").to_string();
                let (status, body) = if path == "/" { ("200 OK", PAGE) } else { ("404 Not Found", "no") };
                let reply = format!(
                    "HTTP/1.1 {status}\r\ncontent-type: text/html\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = s.write_all(reply.as_bytes()).await;
            });
        }
    });
    port
}

#[test]
#[ignore = "starts a headless Edge or Chrome"]
fn drives_a_real_browser() {
    let data = crate::store::testing::folder();
    /// (A browser left by a failed test is ended all the same.)
    struct Ends;
    impl Drop for Ends {
        fn drop(&mut self) {
            end_all();
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
    }
    let _ends = Ends;
    if processes::find_browser().is_empty() {
        return;
    }
    task::run(async {
        let port = serve().await;
        let chat = "browser-test";
        let said = open(chat, &format!("localhost:{port}")).await.unwrap();
        let first = format!("Opened http://localhost:{port}/: “Test page”. The server answered 200; it loaded in");
        assert!(said.starts_with(&first), "{said}");
        assert!(said.contains("Requests that failed (1):\n- 404 http://localhost:"), "{said}");
        assert_eq!(pages_of(chat), vec![format!("http://localhost:{port}/")]);
        let pid = state::BROWSERS.with_borrow(|b| b[chat].pid);
        assert!(pid != 0 && crate::base::proc::alive(pid));

        let shot = screenshot(chat, false).await.unwrap();
        assert!(shot.png.starts_with(b"\x89PNG") && shot.mime == "image/png", "{}", shot.mime);
        // (The page scrolls: its bar takes 15 px of the window.)
        assert_eq!((shot.width, shot.height), (1265, 800));
        assert!(
            shot.note.starts_with("what shows in the window, 1265×800 px, of a page 3000 px high"),
            "{}",
            shot.note
        );
        assert!(shot.look.starts_with("Window 1280×800 px; the page is 3000 px high"), "{}", shot.look);

        let said = click(chat, Some("Press me"), None).await.unwrap();
        assert!(said.starts_with("Clicked <button> “Press me”."), "{said}");
        assert!(said.contains("Console errors (1):\n- boom 42"), "{said}");
        let said = type_text(chat, "Your name", "Ada", false).await.unwrap();
        assert_eq!(said, "Typed “Ada” into <input#name>.");
        let said = type_text(chat, "#pick", "two", false).await.unwrap();
        assert_eq!(said, "Picked “Two” in <select#pick>.");
        let said = text(chat).await.unwrap();
        assert!(said.starts_with(&format!("“Test page” (http://localhost:{port}/):\n\n# Pressed")), "{said}");
        assert!(said.contains("[field: Your name = “Ada”]"), "{said}");
        let said = console_of(chat).await.unwrap();
        assert!(said.starts_with("Console errors (1):\n- boom 42\nRequests that failed (1):"), "{said}");
        let said = scroll(chat, &json!("bottom")).await.unwrap();
        assert_eq!(said, "Scrolled: the window now shows 2200–3000 of the page's 3000 px.");
        let said = inspect(chat, &json!({ "selector": "h1", "props": ["--x", "bad prop"] })).await.unwrap();
        assert!(said.starts_with("1 element matches h1:\n  <h1> at "), "{said}");
        let said = inspect(chat, &json!({ "x": 5, "y": 5 })).await.unwrap();
        assert!(said.starts_with("At 5,5 the window shows rgb(255, 255, 255) (#ffffff)."), "{said}");
        // What a model says is there, checked (code/shown).
        let no = json!({ "selector": "", "text": "", "style": {}, "gone": false, "beside": "", "names": [] });
        let ask = |more: Value| {
            let mut a = no.clone();
            a.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            a
        };
        let yes = confirm(chat, &ask(json!({ "selector": "h1", "text": "pressed", "style": { "margin-top": "0" }, "names": ["Press me", "nowhere"] }))).await.unwrap();
        assert!(yes["ok"] == true && yes["loaded"] == true && yes["named"] == 1, "{yes}");
        assert!(yes["shot"].is_string() && yes["errors"].as_array().unwrap().len() == 2, "{yes}");
        for (claim, why) in [
            (json!({ "selector": "h1", "text": "Hello" }), "It doesn't say “Hello”. It is <h1> “Pressed”."),
            (json!({ "selector": ".none" }), "There is no “.none” on this page now."),
            (
                json!({ "selector": "h1", "style": { "color": "red" } }),
                "The style isn't so: color is rgb(0, 0, 0) there, not red",
            ),
            (json!({ "text": "Press me", "gone": true, "beside": "away" }), "It's still there: <button> “Press me”."),
            (json!({ "text": "Old", "gone": true, "beside": "Elsewhere" }), "“Elsewhere” isn't on this page"),
        ] {
            let got = confirm(chat, &ask(claim)).await.unwrap();
            assert!(got["ok"] == false && got["why"].as_str().unwrap().starts_with(why), "{got}");
        }
        let got = confirm(chat, &ask(json!({ "text": "Old", "gone": true, "beside": "away", "names": ["nowhere"] })))
            .await
            .unwrap();
        assert!(got["ok"] == true && got["named"] == 0 && got["loaded"] == true, "{got}");
        let said = viewport(chat, 390.0, 844.0).await.unwrap();
        let phone = "The window is now 390×844 px (as on a phone). Take a picture with browser_screenshot to see it.";
        assert_eq!(said, phone);
        let said = scroll(chat, &json!(0)).await.unwrap();
        assert!(said.starts_with("Scrolled: the window now shows 0–844"), "{said}");
        let said = click(chat, Some("away"), None).await.unwrap();
        assert!(said.contains("That led to example.com, which isn't on this computer"), "{said}");

        let check = page_check(chat, &format!("http://127.0.0.1:{port}/")).await;
        assert!(check.ok && check.title == "Test page" && check.png.is_some(), "{check:?}");
        assert_eq!(check.errors, vec![format!("Request failed: 404 http://127.0.0.1:{port}/missing.js")]);

        close_browser(chat);
        sleep(2500).await;
        assert!(!crate::base::proc::alive(pid), "the browser was ended");
        assert!(state::BROWSERS.with_borrow(|b| b.is_empty()));
        let left = std::fs::read_dir(data.path().join("code").join("browser")).map(|d| d.count()).unwrap_or(0);
        assert_eq!(left, 0, "its folder was taken away");
    });
}
