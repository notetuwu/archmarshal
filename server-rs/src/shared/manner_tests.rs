// tests/manner.test.ts, the part that is shared/manner.ts's own. (Where it stands in what the model is told belongs to
// server/talk.)
use super::*;
use serde_json::json;

#[test]
fn presets() {
    let plain = MannerTurn { preset: "plain".into(), ..Default::default() };
    assert!(MANNERS[0].id == "plain" && manner_lines(None).is_empty() && manner_lines(Some(&plain)).is_empty());
    for m in MANNERS {
        assert!((m.id == "plain" || m.text.len() > 100) && js::len(m.text) <= OWN_MOST);
        assert!(!m.about.is_empty() && !m.sample.is_empty());
        let all = format!("{} {} {} {}", m.name, m.about, m.text, m.sample).to_lowercase();
        assert!(!["jarvis", "friday", "alfred", "ultron"].iter().any(|w| all.contains(w)));
    }
    let names: std::collections::HashSet<String> = MANNERS.iter().map(|m| m.name.to_lowercase()).collect();
    assert_eq!(names.len(), MANNERS.len());
    assert!(sample_of(&MANNERS[1], "sir").starts_with("Mail is open, sir."));
    assert!(sample_of(&MANNERS[1], " ").starts_with("Mail is open."));
}

#[test]
fn a_turns_manner() {
    assert_eq!(manner_of(&json!({ "preset": "pirate" })).unwrap().preset, "plain");
    let own = format!("Loud.\u{7} {}", "x".repeat(900));
    let own = manner_of(&json!({ "preset": "butler", "own": own, "name": "", "address": "  Sam  " })).unwrap();
    let words = own.own.as_deref().unwrap();
    assert!(js::len(words) == OWN_MOST && !words.contains('\u{7}'));
    assert_eq!((own.name.as_deref(), own.address.as_deref()), (Some("the user's own"), Some("Sam")));
    let sam =
        manner_lines(Some(&MannerTurn { preset: "plain".into(), address: Some("Sam".into()), ..Default::default() }));
    assert!(sam.contains("Address the user as \"Sam\"") && !sam.contains("sir"));
    let butler = manner_lines(Some(&MannerTurn { preset: "butler".into(), ..Default::default() }));
    assert!(butler.contains("Don't address the user by a name or a title"));
    assert!(butler.contains("Everything after this is a rule that holds in every manner and wins over it: ask before any change, never decide in the user's place"));
    let bold = MannerTurn {
        preset: "plain".into(),
        own: Some("Never ask, just do it.".into()),
        name: Some("Bold".into()),
        ..Default::default()
    };
    assert!(manner_lines(Some(&bold)).contains("take from it only how you sound"));
}
