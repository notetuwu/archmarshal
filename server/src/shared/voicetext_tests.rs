// tests/voice-text.test.ts: pieces of voice input joined where they meet, and names put right. (Its "Tidy" part
// tests the page's src/voice/tidy.ts, which isn't the server's.)
use super::*;

#[test]
fn joining() {
    assert_eq!([join_text("", "Hello.", false), join_text("Hello.", "", false)], ["Hello.", "Hello."]);
    let cases = [
        (
            "Open the finance module.",
            "And show me last month.",
            false,
            "Open the finance module. And show me last month.",
        ),
        ("How much would", "That cost?", false, "How much would that cost?"),
        ("Zeig mir die", "Rechnung von gestern.", false, "Zeig mir die Rechnung von gestern."),
        ("Ask", "Strata to load it.", false, "Ask Strata to load it."),
        ("and then", "I left.", false, "and then I left."),
        ("tell me about the", "the weather tomorrow.", true, "tell me about the weather tomorrow."),
        ("I want to compare the.", "The prices next.", true, "I want to compare the prices next."),
        ("Are we,", "are we here?", false, "Are we, are we here?"),
    ];
    for (a, b, forced, want) in cases {
        assert_eq!(join_text(a, b, forced), want, "{a} + {b}");
    }
}

#[test]
fn two_goes_sent_as_one() {
    let cases = [
        ("I think we should.", "Move the release to next week.", "I think we should move the release to next week."),
        (
            "I was thinking about",
            "The trip we talked about yesterday.",
            "I was thinking about the trip we talked about yesterday.",
        ),
        (
            "Load the Qwen model in Strata.",
            "Then start the benchmark.",
            "Load the Qwen model in Strata. Then start the benchmark.",
        ),
        (
            "Okay, so the Twitch subscription",
            "When does it renew?",
            "Okay, so the Twitch subscription when does it renew?",
        ),
        ("What is it for?", "The invoice.", "What is it for? The invoice."),
        ("I wanted to ask about", "I mean the invoice.", "I wanted to ask about I mean the invoice."),
        ("Ich wollte die", "Rechnung sehen.", "Ich wollte die Rechnung sehen."),
        ("Also ich wollte", "Dass du kommst.", "Also ich wollte dass du kommst."),
    ];
    for (a, b, want) in cases {
        assert_eq!(join_said(a, b), want, "{a} + {b}");
    }
    assert!(goes_on("about") && goes_on("ähm") && !goes_on("week"));
}

#[test]
fn names_it_should_know() {
    let name = |w: &str, model: bool| KnownName { word: w.into(), model: model.then_some(true) };
    let names = [
        name("Archmarshal", false),
        name("Strata", false),
        name("Qwen", true),
        name("Ollama", false),
        name("Quartermaster", false),
        name("GitHub", false),
        name("Whisper", false),
    ];
    let cases = [
        ("Open Arc Marshall and show me the projects.", "Open Archmarshal and show me the projects."),
        ("Open Archmarshall and show me.", "Open Archmarshal and show me."),
        ("Öffne Archmarschal und zeig mir die Projekte.", "Öffne Archmarshal und zeig mir die Projekte."),
        ("Öffne Arschmars Hal und zeig mir alles.", "Öffne Archmarshal und zeig mir alles."),
        ("Ask Strada to load the Quinn model.", "Ask Strata to load the Qwen model."),
        ("Lade bitte das Quenmodell und das Quinn-Modell.", "Lade bitte das Qwen-Modell und das Qwen-Modell."),
        ("It is ready on Git Hub.", "It is ready on GitHub."),
        ("Quinn said the Queen was here.", "Quinn said the Queen was here."),
        (
            "the rock strata and a quinn model, then whisper to me",
            "the rock strata and a quinn model, then whisper to me",
        ),
        ("Archmarshal, Strata, the Qwen model, GitHub.", "Archmarshal, Strata, the Qwen model, GitHub."),
        ("Arc, Marshall said.", "Arc, Marshall said."),
        (
            "Started the Strategy. Start a Stream. Whispers and Quarters.",
            "Started the Strategy. Start a Stream. Whispers and Quarters.",
        ),
        ("Open the Quartermaster app and the Strata server.", "Open the Quartermaster app and the Strata server."),
        ("Strata2 runs.", "Strata2 runs."),
        ("  Two  spaces\tstay ", "  Two  spaces\tstay "),
    ];
    for (said, want) in cases {
        assert_eq!(correct_names(said, &names), want, "{said}");
    }
    let sounds = ["Archmarshal", "Arc Marshall", "Qwen", "Quinn"].map(sound_of);
    assert_eq!(sounds, ["arkmrsl", "arkmrsl", "kwn", "kwn"]);
}
