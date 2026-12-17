// Words of the app's own that the dictionaries lack or get wrong, and how Kokoro should say them. Data only.

pub enum Said {
    /// Other words that the dictionaries have ("read me").
    Words(&'static str),
    /// Phonemes, [British, American].
    Sounds(&'static str, &'static str),
}
use Said::*;

/// How words the dictionaries lack or get wrong are said, the app's own first: either other words that the
/// dictionaries have ("read me"), or phonemes, [British, American] (Misaki's: ˈ before the stressed vowel, A I O Q W Y
/// for the vowels of "day", "high", American "go", British "go", "how", "boy"). Looked up as written, then in any case;
/// "Archmarshal's" and "Qwens" are made from them. Checked by ear (the recogniser) and by what the network guessed.
pub const OWN_WORDS: &[(&str, Said)] = &[
    ("Archmarshal", Sounds("ˌɑːʧmˈɑːʃᵊl", "ˌɑɹʧmˈɑɹʃᵊl")),
    ("Qwen", Sounds("kwˈɛn", "kwˈɛn")),
    ("Lindau", Sounds("lˈɪndW", "lˈɪndW")),
    ("Ollama", Sounds("ɒlˈɑːmə", "ɑlˈɑmə")),
    ("Kokoro", Sounds("kəkˈɔːɹQ", "kəkˈɔɹO")),
    ("Gmail", Words("G mail")),
    ("GitHub", Words("git hub")),
    ("JSON", Sounds("ʤˈAsən", "ʤˈAsən")),
    ("JavaScript", Words("java script")),
    ("localhost", Words("local host")),
    ("README", Words("read me")),
    ("npm", Words("N P M")),
    ("ONNX", Sounds("ˈɒnᵊks", "ˈɑnᵊks")),
    ("Ctrl", Words("control")),
    ("Kubernetes", Sounds("kˌuːbənˈɛtiːz", "kˌubəɹnˈɛTiz")),
    ("Vite", Sounds("vˈiːt", "vˈit")),
    ("nginx", Words("engine X")),
    ("macOS", Words("mac O S")),
];
