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
fn real_dictionaries() {
    let Ok(dir) = std::env::var("KOKORO_DIR") else { return };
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
