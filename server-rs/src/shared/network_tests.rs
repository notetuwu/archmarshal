// tests/network.test.ts, the part that is shared/network.ts's own: where an address is, loose addresses made whole.
// (The rest, with fake servers on other computers, belongs to server/ai and server/machines.)
use super::*;

#[test]
fn where_an_address_is() {
    let places = [
        ("http://127.0.0.1:11434", "here"),
        ("http://localhost:8080", "here"),
        ("http://[::1]:1234", "here"),
        ("http://127.5.0.1", "here"),
        ("http://192.168.1.50:11434", "network"),
        ("http://10.0.0.7", "network"),
        ("http://172.16.0.1", "network"),
        ("http://172.31.255.254", "network"),
        ("http://172.32.0.1", "online"),
        ("http://172.15.0.1", "online"),
        ("http://169.254.10.20", "network"),
        ("http://100.64.0.1", "network"),
        ("http://100.127.255.1", "network"),
        ("http://100.128.0.1", "online"),
        ("http://100.63.0.1", "online"),
        ("http://[fd12:3456::1]:11434", "network"),
        ("http://[fc00::5]", "network"),
        ("http://[fe80::1]", "network"),
        ("http://[2001:db8::1]", "online"),
        ("http://raspberrypi.local:11434", "network"),
        ("http://nas.lan", "network"),
        ("http://box.home.arpa", "network"),
        ("http://pi:8080", "network"),
        ("https://pi.tail1234.ts.net", "network"),
        ("https://api.openai.com/v1", "online"),
        ("http://8.8.8.8", "online"),
        ("https://example.com", "online"),
        ("not an address", "online"),
    ];
    for (u, want) in places {
        assert_eq!(place_of_url(u).as_str(), want, "place of {u}");
    }
    assert_eq!(place_of_server("https://my.example.org/v1", Some(true)), ModelPlace::Network);
    assert_eq!(place_of_server("http://192.168.1.9/v1", Some(false)), ModelPlace::Online);
    assert_eq!(place_of_server("http://127.0.0.1:1234/v1", Some(false)), ModelPlace::Here);
    assert_eq!(place_of_server("http://192.168.1.9:1234/v1", None), ModelPlace::Network);
}

#[test]
fn loose_addresses() {
    let loose = [
        ("raspberrypi.local", "http://raspberrypi.local", "http://raspberrypi.local/v1"),
        ("192.168.1.50:11434", "http://192.168.1.50:11434", "http://192.168.1.50:11434/v1"),
        ("http://192.168.1.50:8080/v1", "http://192.168.1.50:8080", "http://192.168.1.50:8080/v1"),
        ("http://pi:8080/v1/", "http://pi:8080", "http://pi:8080/v1"),
        ("  pi:1234/v1/models ", "http://pi:1234", "http://pi:1234/v1"),
        (
            "https://gw.example.com/api/openai/v1",
            "https://gw.example.com/api/openai/v1",
            "https://gw.example.com/api/openai/v1",
        ),
        ("HTTP://Pi.Local:11434/api/tags", "http://pi.local:11434", "http://pi.local:11434/v1"),
        ("[fd00::2]:11434", "http://[fd00::2]:11434", "http://[fd00::2]:11434/v1"),
    ];
    for (typed, ollama, openai) in loose {
        let a = loose_address(typed).unwrap_or_else(|| panic!("{typed} is an address"));
        assert_eq!(base_for(ServerKind::Ollama, &a), ollama, "loose {typed} (Ollama)");
        assert_eq!(base_for(ServerKind::Openai, &a), openai, "loose {typed} (OpenAI)");
    }
    assert_eq!(loose_address(""), None);
    assert_eq!(loose_address("my pi"), None);
    assert_eq!(loose_address("ftp://pi"), None);
    assert!(key_in_the_open("http://8.8.8.8/v1", true));
    assert!(!key_in_the_open("http://192.168.1.2/v1", true));
    assert!(!key_in_the_open("https://example.com/v1", true));
}
