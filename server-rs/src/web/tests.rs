// A page's HTML as text, and the site of an address.
use super::*;

#[test]
fn a_page_as_text() {
    let para = "<p>Zustand 5 drops React 17 and needs React 18 or newer, says its release page.</p>".repeat(20);
    let menu: String = (0..8).map(|i| format!("<li><a href=\"/x{i}\">Menu {}</a></li>", ["a", "b"][i % 2])).collect();
    let html = format!(
        "<html><head><title>Zustand &amp; 5</title><meta property=\"article:published_time\" content=\"2024-10-01T10:00\"></head><body><nav>skip</nav><ul>{menu}</ul><script>var a = '</p>';</script><article><h2>New</h2>{para}<p data-x=\"a>b\">&#x41;&#66;&nbsp;x</p></article><!-- gone --></body></html>"
    );
    let got = extract(&html);
    assert_eq!(got.title, "Zustand & 5");
    assert_eq!(got.date.as_deref(), Some("2024-10-01"));
    assert!(got.text.starts_with("## New\nZustand 5 drops React 17"), "{}", &got.text[..80]);
    assert!(got.text.ends_with("AB\u{a0}x"), "{}", got.text);
    assert!(!got.text.contains("skip") && !got.text.contains("var a") && !got.text.contains("gone"));
    let plain = extract(&format!("<body><header>Top</header><ul>{menu}</ul><p>Hi</p></body>"));
    assert_eq!(plain.text, "Hi");
    assert_eq!(site_of("https://www.example.com/a"), "example.com");
    assert_eq!(site_of("nope"), "");
}

#[test]
fn only_public_pages() {
    crate::base::task::run(async {
        let s = crate::base::Signal::new();
        let e = read_page("not an address", &s).await.unwrap_err();
        assert_eq!(e.message, "That isn't a web address.");
        let e = read_page("http://127.0.0.1:9/x", &s).await.unwrap_err();
        assert_eq!(
            e.message,
            "That address is on this computer or the home network: only pages on the internet are read."
        );
        let e = read_page("http://[::1]/x", &s).await.unwrap_err();
        assert!(e.message.starts_with("That address is on this computer"));
        let e = read_page("ftp://example.com/x", &s).await.unwrap_err();
        assert_eq!(e.message, "Only http and https pages can be read.");
    });
}
