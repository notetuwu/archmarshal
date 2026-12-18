// Kokoro's phonemes, with a few words of Misaki's dictionaries written here (the real ones are a download). With
// KOKORO_DIR set to a downloaded data/voice/kokoro, also the real dictionaries and the network on the app's words.
use super::*;
use crate::base::*;

fn gold() -> Value {
    json!({
        "the": "ðə", "to": "tˈuː", "a": "ɐ", "an": "ɐn", "am": "ˈam",
        "used": { "DEFAULT": "jˈuːzd", "VBD": "jˈuːst" },
        "apple": "ˈapᵊl", "end": "ˈɛnd", "test": "tˈɛst", "run": "ɹˈʌn", "file": "fˈIl", "mail": "mˈAl",
        "well": "wˈɛl", "known": "nˈQn", "it": "ɪt", "I": "ˈI", "hello": "həlˈQ", "G": "ʤˈiː", "P": "pˈiː",
        "U": "jˈuː", "M": "ˈɛm", "N": "ˈɛn", "read": "ɹˈɛd", "me": "mˈiː", "marshal": "mˈɑːʃᵊl", "wait": "wˈAt",
        "at": "at"
    })
}

#[test]
fn says_words_as_misaki() {
    let lex = lexicon(gold(), json!({}), true);
    let none: Guess = Rc::new(|_| None);
    let ps = |t: &str| phonemize(t, &lex, &none, true);
    assert_eq!(ps("Hello, the end."), "həlˈQ, ði ˈɛnd.");
    assert_eq!(ps("the test"), "ðə tˈɛst");
    assert_eq!(ps("to it, to run"), "tʊ ɪt, tə ɹˈʌn");
    assert_eq!(ps("an apple"), "ɐn ˈapᵊl");
    assert_eq!(ps("I run."), "ˌI ɹˈʌn.");
    assert_eq!(ps("I used to run"), "ˌI jˈuːst tə ɹˈʌn");
    assert_eq!(ps("tests mails waited running"), "tˈɛsts mˈAlz wˈAtɪd ɹˈʌnɪŋ");
    assert_eq!(ps("GPU"), "ʤˌiːpˌiːjˈuː");
    assert_eq!(ps("at p.m."), "at pˌiːˈɛm.");
    assert_eq!(ps("well-known"), "wˌɛl nˈQn");
    assert_eq!(ps("Qwen in Lindau"), "kwˈɛn ɪn lˈɪndW");
    assert_eq!(ps("Qwens"), "kwˈɛnz");
    assert_eq!(ps("README"), "ɹˈɛd mˈiː");
    let zorbl: Guess = Rc::new(|w| (w == "Zorbl").then(|| "zˈɔːbᵊl".to_string()));
    assert_eq!(phonemize("Zorbl", &lex, &zorbl, true), "zˈɔːbᵊl");
    assert_eq!(ps("Zorbl test"), "tˈɛst");
    // (JavaScript found "constructor" on every object and failed on it.)
    assert_eq!(ps("constructor"), "");
}

#[test]
#[ignore = "needs Kokoro's dictionaries (a download): KOKORO_DIR=<data>/voice/kokoro cargo test phonemes -- --ignored"]
fn real_dictionaries() {
    let dir = std::env::var("KOKORO_DIR").expect("KOKORO_DIR");
    let dir = std::path::Path::new(&dir);
    let read = |f: &str| serde_json::from_slice::<Value>(&std::fs::read(dir.join(f)).unwrap()).unwrap();
    let gb = lexicon(read("misaki/gb_gold.json"), read("misaki/gb_silver.json"), true);
    let guess = load_guess(&std::fs::read(dir.join("guess/gb.safetensors")).unwrap(), &read("guess/gb.json")).unwrap();
    assert_eq!(
        phonemize("Archmarshal opened Finance and Strata.", &gb, &guess, true),
        "ˌɑːʧmˈɑːʃᵊl ˈQpᵊnd fˈInans and stɹˈɑːtə."
    );
    assert_eq!(
        phonemize("At five p.m. in twenty twenty-five.", &gb, &guess, true),
        "ˌat fˈIv pˌiːˈɛm ɪn twˈɛnti twˈɛnti fˌIv."
    );
    assert_eq!(guess("Hetzner").as_deref(), Some("hˈɛtsnə"));
}

/// The TypeScript's phonemes of a few thousand words and sentences of the project's own texts (fixture.json), said
/// again here: they must be the same. Needs KOKORO_DIR (the dictionaries are a download).
#[test]
#[ignore = "needs Kokoro's dictionaries (a download): KOKORO_DIR=<data>/voice/kokoro cargo test phonemes -- --ignored"]
fn same_as_the_typescript() {
    let dir = std::env::var("KOKORO_DIR").expect("KOKORO_DIR");
    let dir = std::path::Path::new(&dir);
    let read = |f: &str| serde_json::from_slice::<Value>(&std::fs::read(dir.join(f)).unwrap()).unwrap();
    let fixture: Value = serde_json::from_str(include_str!("fixture.json")).unwrap();
    let texts =
        |k: &str| fixture[k].as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect::<Vec<_>>();
    let (words, sentences) = (texts("words"), texts("sentences"));
    let mut wrong = Vec::new();
    for accent in ["gb", "us"] {
        let lex = lexicon(
            read(&format!("misaki/{accent}_gold.json")),
            read(&format!("misaki/{accent}_silver.json")),
            accent == "gb",
        );
        let net = std::fs::read(dir.join(format!("guess/{accent}.safetensors"))).unwrap();
        let guess = load_guess(&net, &read(&format!("guess/{accent}.json"))).unwrap();
        for (k, list) in [&words, &sentences].into_iter().enumerate() {
            for (i, t) in list.iter().enumerate() {
                let want = fixture[accent][k][i].as_str().unwrap();
                let got = phonemize(t, &lex, &guess, true);
                if got != want {
                    wrong.push(format!("{accent} {t:?}: {got:?} ≠ {want:?}"));
                }
            }
        }
    }
    assert!(
        wrong.is_empty(),
        "{} wrong:\n{}",
        wrong.len(),
        wrong.iter().take(30).cloned().collect::<Vec<_>>().join("\n")
    );
}
