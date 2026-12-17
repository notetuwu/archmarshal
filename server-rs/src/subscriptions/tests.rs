// Subscriptions: the ways a sender offers, who sent it, and that no address on this computer or its network is asked.
use super::leave::{outside, private};
use super::scan::{sender_of, ways_of};
use crate::base::*;

#[test]
fn reads_the_ways_to_leave() {
    let w =
        ways_of("<mailto:leave@list.example?subject=bye>, < https://list.example/u/1 >", "List-Unsubscribe=One-Click");
    assert_eq!(w.mailto.as_deref(), Some("mailto:leave@list.example?subject=bye"));
    assert_eq!(w.one_click.as_deref(), Some("https://list.example/u/1"));
    let w = ways_of("<http://list.example/u>", "List-Unsubscribe=One-Click");
    assert_eq!((w.web.as_deref(), w.one_click), (Some("http://list.example/u"), None));
    assert_eq!(sender_of("\"News\" <News@Example.org>"), ("News".into(), "news@example.org".into()));
    assert_eq!(sender_of("x@y.z"), ("x@y.z".into(), "x@y.z".into()));
    assert_eq!(sender_of("Nobody"), ("Nobody".into(), String::new()));
}

#[test]
fn never_asks_the_local_network() {
    for ip in [
        "127.0.0.1",
        "10.1.2.3",
        "192.168.0.1",
        "172.20.0.1",
        "100.100.1.1",
        "169.254.1.1",
        "::1",
        "fd00::1",
        "fe80::1",
        "::ffff:127.0.0.1",
    ] {
        assert!(private(ip), "{ip}");
    }
    assert!(!private("8.8.8.8") && !private("2001:db8::1") && !private("172.32.0.1"));
    task::run(async {
        for u in [
            "https://127.0.0.1/u",
            "https://localhost/u",
            "https://a.local/u",
            "http://8.8.8.8/u",
            "https://u:p@8.8.8.8/",
            "https://[::1]/u",
            "https://0x7f.1/u",
        ] {
            assert!(!outside(&url::Url::parse(u).unwrap()).await, "{u}");
        }
        assert!(outside(&url::Url::parse("https://8.8.8.8/u").unwrap()).await);
    });
}
