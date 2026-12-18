// The names voice input should know, put right in its text afterwards (shared::voice_names' correct_names).
// Parakeet can't be told which words to expect, so the names it'll meet here are put right afterwards where that's safe:
// Archmarshal's own, the apps', the projects', the models' (the words of their names), and the person's own list
// (Settings → Voice input, kept in data/voice/words.json).
use super::files::{read_json, voice_dir};
use crate::base::*;
use crate::shared::voice_names::KnownName;
use indexmap::IndexMap;
use std::cell::{Cell, RefCell};
use std::path::PathBuf;

pub fn words_file() -> PathBuf {
    voice_dir().join("words.json")
}
pub fn own_words() -> Vec<String> {
    let w = read_json(&words_file());
    let Some(w) = w["words"].as_array() else { return Vec::new() };
    w.iter().filter_map(Value::as_str).map(js::trim).filter(|x| !x.is_empty()).map(str::to_string).collect()
}
const BUILT_IN: [(&str, bool); 8] = [
    ("Archmarshal", false),
    ("Strata", false),
    ("Ollama", false),
    ("Parakeet", false),
    ("Supertonic", false),
    ("Quartermaster", false),
    ("GitHub", false),
    ("Qwen", true),
];
/// Words in models' names that are plain words, not names.
const PLAIN: &str = r"^(Default|Latest|Preview|Instruct|Chat|Mini|Nano|Flash|Lite|Pro|Plus|Max|Turbo|Model|Thinking|Reasoning|Coder|Code|Vision|Base|Large|Small|Medium|Recommended|Fast|Experimental|Free|Online|Local)$";

thread_local! {
    /// The names gathered from the apps, the projects and the models (a minute old at most; gathered while it listens).
    static GATHERED: RefCell<(i64, Vec<KnownName>)> = const { RefCell::new((0, Vec::new())) };
    static GATHERING: Cell<bool> = const { Cell::new(false) };
}
pub async fn gather() {
    if GATHERING.get() || js::now() - GATHERED.with_borrow(|g| g.0) < 60_000 {
        return;
    }
    GATHERING.set(true);
    let mut names = Vec::new();
    for a in crate::apps::live_apps().await {
        names.push(KnownName { word: a.name, model: None });
    }
    for p in crate::projects::project_list() {
        names.push(KnownName { word: p.name, model: None });
    }
    // A model's name, by the words in it that are names ("Qwen3.6 27B" → Qwen; "Claude Opus 4.5" → Claude, Opus).
    let models = tokio::select! {
        l = crate::ai::list_models() => l.models,
        () = sleep(5000) => Vec::new(),
    };
    for m in models {
        for w in crate::rx!(r"\p{Lu}[\p{L}]{2,}", "u").find_iter(&m.name) {
            let w = &m.name[w.range()];
            if !re!(PLAIN).is_match(w) {
                names.push(KnownName { word: w.to_string(), model: Some(true) });
            }
        }
    }
    GATHERED.set((js::now(), names));
    GATHERING.set(false);
}
/// Every name it knows, each once (a name that is also a word of a model's is a model's).
pub fn known_names() -> Vec<KnownName> {
    let mut by: IndexMap<String, KnownName> = IndexMap::new();
    let built: Vec<KnownName> =
        BUILT_IN.iter().map(|(w, m)| KnownName { word: w.to_string(), model: m.then_some(true) }).collect();
    let own: Vec<KnownName> = own_words().into_iter().map(|word| KnownName { word, model: None }).collect();
    let gathered = GATHERED.with_borrow(|g| g.1.clone());
    for n in built.into_iter().chain(own).chain(gathered) {
        let k = n.word.to_lowercase();
        // (One word each: a name of several words, "Finance module", is heard right as its words are.)
        let len = js::len(&n.word);
        if (3..=40).contains(&len) && !re!(r"\s").is_match(&n.word) {
            let had = by.get(&k);
            let word = had.map_or(n.word.clone(), |h| h.word.clone());
            let model = if had.and_then(|h| h.model) == Some(true) { Some(true) } else { n.model };
            by.insert(k, KnownName { word, model });
        }
    }
    by.into_values().collect()
}
